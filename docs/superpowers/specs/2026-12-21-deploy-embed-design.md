# Static deploy + embeddable scenarios (Milestone 6, part 13) — design

Status: approved by the owner 2026-12-21 ("1").

## Intent

The owner chose **GitHub Pages** for static hosting and **play-only embed mode** for embeddable scenarios (`1, 1`). Hosting the static build unlocks **Friend challenges** links and shared plays for real friends without adding a backend, database or login. Embeddable scenarios let anyone paste an `<iframe>` into a blog, coaching doc or forum so readers can face a single shared play right on the page.

## Goals

- **Subpath-safe build & offline worker:** Vite `base` reads `VITE_BASE` (default `'/'`), `src/main.tsx` registers `${import.meta.env.BASE_URL}sw.js`, and `public/sw.js` uses the stamped base path for precaching and navigation fallback.
- **GitHub Pages workflow:** `.github/workflows/deploy.yml` runs lint, typecheck, unit tests, builds with `VITE_BASE=/<repo>/`, and publishes `dist/` to GitHub Pages on push to `main` (and manual dispatch).
- **Copy embed code (Editor):** a `Copy embed` button beside `Copy link` in `Editor.tsx` copies an `<iframe>` snippet pointing to `<origin><pathname>?embed=1#<share-hash>` (with the same fallback input if clipboard is unavailable).
- **Play-only embed mode (`?embed=1#s=...`):**
  - Opens straight into the shared scenario — no main menu, editor, pause menu, shot setup, settings, or clip export.
  - Plays the shared seed on shot 1, then fresh seeds on **Try again** (`N`). **Replay** (`R`) works normally.
  - HUD shows the play name and a small **Open in Goalie Sim** link (`target="_blank" rel="noopener"`) that opens the full app with the `#s=` hash in a new tab.
  - Does not overwrite the visitor's persisted `play`, `setup`, or shot history (`recordAs = null`).
  - A missing or damaged `#s=` hash in embed mode shows a clean error card with an **Open Goalie Sim** link, never a crash.

## Non-goals

- Backend, accounts, database, analytics, or custom domain setup.
- Embedding Full game, Daily Shootout, Real Games, or Friend Challenges (plays only).
- Pushing or deploying without the owner's explicit go-ahead after merge.

## Constraints

- Client-only, no new dependencies.
- Local dev, production build, and Playwright tests keep `base: '/'` by default.
- Entry download (`dist/assets/index-*.js`) stays under 1,355,000 B (raised from 1,354,000 B by the owner). If it does not fit, stop and ask the owner.
- No NHL/team logos or claims that the site improves real goaltending.

## Design details

### 1. Subpath-safe build & GitHub Pages
- `vite.config.ts`: set `base: process.env.VITE_BASE || '/'`. In `stampServiceWorker`, capture `configResolved(cfg)` to get `base = cfg.base` (guaranteed trailing `/`), stamp `__BASE__` and `${base}${f.fileName}` into `dist/sw.js`.
- `public/sw.js`: `const BASE = '__BASE__';` and use `BASE` in `keep(cache, BASE, ...)` and `cache.match(BASE)`.
- `src/main.tsx`: `navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)`.
- `.github/workflows/deploy.yml`: Node 22, `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `VITE_BASE=/${{ github.event.repository.name }}/ npm run build`, `actions/upload-pages-artifact`, `actions/deploy-pages`.

### 2. Embeddable scenarios
- `embedSnippet(url: string): string` in `src/ui/playEdit.ts` (pure helper, unit-tested): builds `<iframe src="..." width="800" height="500" style="border:0" allowfullscreen loading="lazy" title="Goalie Sim"></iframe>`.
- `store.ts`: `embed: { title: string; openUrl: string; error?: string } | null` (default `null`, not persisted).
- Lazy `src/ui/embed.ts` (keeps entry tiny):
  - `openEmbed(hash: string)`: decodes `#s=` via `decodeShare`; on missing/invalid sets `embed: { title: 'Goalie Sim', openUrl, error: ... }`; on valid builds the scenario in memory (not touching persisted `play`/`setup`), starts shot 1 with `seed` and `recordAs = null`, sets `screen: 'play', embed: { title: shared.play.name, openUrl }`.
  - `nextEmbedShot()`: starts the same embedded scenario with a fresh seed (guarded so `N` mid-shot is ignored when `!st.result`).
- `App.tsx`: on load, if `new URLSearchParams(location.search).get('embed') === '1'`, load `./embed` and call `openEmbed(location.hash)`. When `embed?.error`, show a compact error panel with an "Open Goalie Sim" link.
- `Hud.tsx`: when `embed`, show `embed.title` and an `<a href={embed.openUrl} target="_blank" rel="noopener">Open in Goalie Sim</a>`; hide `Edit play (Tab)`.
- `ResultPanel.tsx`: when `embed`, hide `Save clip`, label Next button `Try again`.
- `actions.ts`: `nextShot` routes to `nextEmbedShot()` when `st.embed`; `openEditor` and `togglePause` return early when `st.embed`.
