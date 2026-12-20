import type { ShotType } from '../sim/config';
import type { Outcome } from '../sim/sim';

// Clip export helpers (no browser APIs): video format, file name and caption text.
export const CLIP = { maxWidth: 1280, bitrate: 5_000_000, tailMs: 1000, fps: 30 };

const FORMATS = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
const LABEL: Record<Outcome, string> = { save: 'SAVE', goal: 'GOAL', post: 'POST', crossbar: 'CROSSBAR', miss: 'MISS' };

/** The first video format the browser can record, MP4 first (it plays in messaging apps). */
export const pickMime = (isSupported: (t: string) => boolean): string | null => FORMATS.find(isSupported) ?? null;

const two = (n: number) => String(n).padStart(2, '0');
/** `goalie-sim-<outcome>-<yyyy-mm-dd-hhmm>.mp4|webm`, local time. */
export function clipFileName(outcome: Outcome, at: Date, mime: string): string {
  const stamp = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}`;
  return `goalie-sim-${outcome}-${stamp}.${mime.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
}

/** Caption line: the shot from the first frame, the outcome label in front once the replay reaches it. */
export function clipCaption(r: { speedMph: number; shotType: ShotType }, outcome: Outcome | null): string {
  const shot = `${Math.round(r.speedMph)} mph ${r.shotType} shot`;
  return outcome ? `${LABEL[outcome]} · ${shot}` : shot;
}

/** Clip frame size: at most CLIP.maxWidth wide, aspect kept, both even (H.264 encoders need even sizes). */
export function clipSize(glW: number, glH: number): { w: number; h: number } {
  const w = Math.min(CLIP.maxWidth, glW);
  return { w: w - (w % 2), h: Math.floor((w * glH) / glW / 2) * 2 };
}
