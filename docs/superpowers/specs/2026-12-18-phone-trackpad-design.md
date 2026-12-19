# Phone layout, offline play and trackpad aim (Milestone 6 part 6): design

Status: approved by the owner, 2026-12-18.

## Intent

Two kinds of player struggle with the current layout, which was built for a desktop with a mouse:

- **Phone players.** Held upright, the result panel covers the top half of the view, including the net and shooter, and the "Drag on the view" hint overlaps the shot label. Sideways play is close to fine. This finishes the Milestone 6 item "Mobile layout, offline play".
- **Laptop players on a trackpad.** Aim follows the cursor's absolute screen position, so reaching from one side of the net to the other takes a sweep across most of the screen. That is often more than one trackpad swipe, too slow for fast shots. The owner asked for "a laptop-based layout" and named trackpad controls as the problem.

Success: on a phone, the net and shooter stay visible in every state, held either way, and the game opens and plays with no connection after one visit. On a trackpad, a short swipe covers the glove's whole range, and the reach slider sets how short.

## Goals

1. Phone layout (narrow or short screens): the result, hints and touch controls never cover the net or the shooter, upright or sideways.
2. Offline play after the first visit, with no new dependency.
3. A Trackpad aim setting: the glove's full reach maps to a smaller area around the middle of the screen, with a sensitivity slider.

## Non-goals and anti-goals

- No redesign of the desktop layout; screens 600 px wide and over and 500 px tall and over look as they do today.
- No locked cursor (pointer lock) and no keyboard aim (both considered and set aside; see Approaches).
- No install prompt or app-store packaging. A home-screen icon may come later.
- Anti-goal: anything that changes recorded inputs or replays. Trackpad scaling applies before the input is recorded, so a replay plays exactly what was played.
- Anti-goal: an offline cache that serves a stale game forever after a new version ships.

## Constraints

- Client-only; no backend. No new npm dependency (the offline worker is hand-written).
- Simulation untouched; replays deterministic.
- HUD and overlays never cover the shooter or the net.
- Entry download under 1,348,855 bytes.
- Rendering values in `src/render/look.ts`; nothing new is created per frame inside `useFrame`.

## Approaches

For trackpads (the owner picked 1):
1. **Trackpad aim setting:** reach scaled into a central area, plus a sensitivity slider. Small, and mouse play is unchanged.
2. Locked cursor with relative movement: precise, but the browser's "press Esc" banner clashes with Esc as pause.
3. Keyboard aim with arrow keys: too many keys held at once alongside movement.

For phones, there is one sensible way: CSS layout rules by screen size, plus a hand-written service worker. A separate mobile app or a framework would add dependencies for no gain.

## What gets built

### Phone layout
- **Phone screen:** viewport narrower than 600 px or shorter than 500 px. CSS media queries, with no device sniffing.
- **Result panel, upright phone:** becomes a compact sheet at the bottom of the screen, full width, over the touch-control area. The net diagram shrinks and the details text stays scrollable. While it shows, the touch controls are hidden, because its own Replay and Next buttons cover what is needed then. The top half of the view (net and shooter) stays clear.
- **Result panel, sideways phone:** keeps its right-side place but limits itself to the screen height and scrolls inside, staying clear of the centre.
- **Touch hint ("Drag on the view…"):** moves below the shot label so they never overlap, and hides after the player's first drag in a session. *(Mine:)* it is kept in memory, not saved, so it shows again on the next visit.
- **Menus, Settings, Shot setup and other panels:** fit within the screen height (`100dvh`) and scroll inside, so nothing is cut off behind the browser's address bar.
- **Other overlays:** captions, the unbound-key notice and the drill prompts stay clear of the touch controls on a phone.

### Offline play
- A service worker, `public/sw.js`, registered only in the production build. The site is assumed to be served from the origin root (as on Vercel). *(Mine:)* a few-line plugin in `vite.config.ts` writes a build id into `sw.js` at build time; it adds no dependency. `sw.js` is not part of the entry chunk and does not count toward its byte limit.
- **Page loads:** network first, falling back to the cached page when offline. A new version shows up on the next online visit.
- **Same-origin files** (scripts, styles, data): cache first, stored on first use. File names carry content hashes, so a new version never collides with an old one. When a new version activates, caches from older versions are deleted.
- **What works offline:** what the player has opened before, including the Real games data if they visited it. The broadcast look loads on the default Medium setting, so it is cached on a first visit. A screen never opened before shows the browser's offline page. Nothing is fetched from other sites.
- **Tests:** *(mine)* Playwright blocks service workers by default (`serviceWorkers: 'block'`), because a worker would bypass the existing request mocking. One test allows them, loads the game, goes offline, reloads, and faces a shot.
- The service worker never touches the simulation or saved data (those stay in localStorage as today).

### Trackpad aim
- **Settings, under Controls or the existing Accessibility area:** "Trackpad aim" (Off/On, default Off) and, when on, "Trackpad reach" from 30% to 100% (default 50%). Reach is the share of the screen, around the centre, that maps to the glove's full range.
- **Mapping:** pointer position p (−1..1 on each axis) becomes clamp(p / reach, −1, 1) before `liveInput` turns it into recorded aim. It applies only when `pointerType === 'mouse'`; touch and pen are unchanged. *(Builder-check calls, mine:)* reach scales the screen, not the net's projected size. At the default view the net sits inside the central area, and the slider lets each player tune it. One reach for both axes, so the cursor and glove keep the same proportions. Changing the setting mid-shot may make the glove jump once; that is acceptable, because it is changed from the pause menu.
- Default Off, because browsers report trackpads and mice the same way, so there is nothing reliable to detect. The Settings line explains it: "For laptop trackpads: a short swipe reaches the whole net."

## Left to the builder

- Exact sizes of the bottom sheet and the shrunken net diagram, judged from screenshots at 390×844, 844×390, 1280×720 and 1440×900.
- Where the Trackpad rows sit in Settings (near Controls).
- The service worker's cache name scheme and how it learns the current version (for example, a build-time constant or the page's own script URLs).
