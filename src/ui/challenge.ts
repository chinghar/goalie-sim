import { avgMs, challengeJson, cleanName, markOf, parseChallenge, planChallenge, type Challenge, type ChallengeScenario, type Row } from '../challenge/challenge';
import { LOOK } from '../render/look';
import { TICK_HZ } from '../sim/config';
import { unlockAudio } from '../audio/sfx';
import { randomSeed, toMenu } from './actions';
import { fromBase64Url, toBase64Url } from './playEdit';
import { session } from './session';
import { useStore } from './store';

// Friend challenges (loaded on first use): drives 10 planned shots and builds #c= links.

const MAX_HASH = 20000;

let challenge: Challenge | null = null;
let shots: { scenario: ChallengeScenario; seed: number }[] = [];
let mine = '';
let reactions: (number | null)[] = [];
let run = 0;

export const currentChallenge = (): Challenge | null => challenge;
export const mineReaction = (): (number | null)[] => reactions;

function face(k: number): void {
  unlockAudio();
  const st = useStore.getState();
  const id = run;
  const shot = shots[k]!;
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = (r) => {
    const cur = useStore.getState();
    if (run !== id || reactions.length !== k || !cur.challenge) return;
    const ms = r.reactionTicks === null ? null : Math.max(0, Math.round((r.reactionTicks / TICK_HZ) * 1000 - cur.settings.lagMs));
    reactions = [...reactions, ms];
    mine += markOf(r.outcome);
    cur.set({ challenge: { card: null, mine } });
  };
  session.startShot({ ...shot.scenario, goalieHeightFt: st.settings.heightFt }, shot.seed, 'Challenge');
  st.set({
    screen: 'play', panel: null, challenge: { card: null, mine }, game: null, shootout: null, realGame: null,
    prompt: null, guess: null, choice: null, blackout: false, trackPct: null, tutorialStep: null, shotCount: st.shotCount + 1,
  });
}

/** Ten new shots at the player's own level, or at the level of the challenge just played. */
export function startChallenge(like: Pick<Challenge, 'level' | 'difficulty'> = useStore.getState().settings): void {
  const inPlay = useStore.getState().screen === 'play';
  challenge = { seed: randomSeed(), level: like.level, difficulty: like.difficulty, rows: [] };
  shots = planChallenge(challenge.seed, challenge.level, challenge.difficulty);
  mine = '';
  reactions = [];
  run++;
  face(0);
  if (inPlay) session.setStart(LOOK.start.settleS + LOOK.start.countS); // coming from the menu counts by itself
}

export function openChallengeLink(hash: string): void {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  const payload = h.startsWith('c=') ? h.slice(2) : h;
  const fail = (reason: string) => useStore.getState().set({ notice: `Couldn't open the challenge: ${reason}.` });
  if (h.length > MAX_HASH) { fail('the link is too long'); return; }
  let json: string;
  try { json = fromBase64Url(payload); } catch { fail('the link is damaged'); return; }
  const parsed = parseChallenge(json);
  if (typeof parsed === 'string') { fail(parsed); return; }
  challenge = parsed;
  shots = planChallenge(parsed.seed, parsed.level, parsed.difficulty);
  mine = '';
  reactions = [];
  run++;
  session.paused = true;
  session.onLiveResult = null;
  useStore.getState().set({
    screen: 'play', panel: null, challenge: { card: 'intro', mine: '' },
    game: null, shootout: null, realGame: null, tutorialStep: null, prompt: null, blackout: false, notice: null,
  });
}

export function beginChallenge(): void {
  if (!challenge || !shots.length) return;
  mine = '';
  reactions = [];
  face(0);
}

export function nextChallengeStep(): void {
  const st = useStore.getState();
  if (!challenge || st.challenge?.card || !st.result) return;
  if (mine.length >= shots.length) {
    session.onLiveResult = null;
    st.set({ challenge: { card: 'end', mine } });
    return;
  }
  face(mine.length);
}

export function challengeUrl(name: string): string {
  const c = challenge!;
  const row: Row = { name: cleanName(name), r: mine, ms: avgMs(mine, reactions) };
  return `${location.origin}${location.pathname}#c=${toBase64Url(challengeJson({ ...c, rows: [...c.rows, row] }))}`;
}

export function leaveChallenge(): void {
  challenge = null;
  shots = [];
  mine = '';
  reactions = [];
  run++;
  toMenu();
}
