# Static Deploy & Embeddable Scenarios Implementation Plan

**Goal:** Subpath-safe static deploy to GitHub Pages + play-only embeddable scenarios (`?embed=1#s=...`) with a **Copy embed** button in the Editor.

**Architecture:**
- `vite.config.ts`, `public/sw.js`, `src/main.tsx`: base-path-aware build and offline service worker (`VITE_BASE`, default `'/'`).
- `.github/workflows/deploy.yml`: GitHub Actions CI + GitHub Pages deploy on push to `main`.
- `src/ui/playEdit.ts`: pure `embedSnippet(url)` helper.
- `src/ui/embed.ts` (lazy): decodes `#s=`, builds the embedded scenario in memory (no persistence/history), runs shot 1 with shared seed and subsequent shots with fresh seeds, and handles damaged/missing links.
- Entry hooks (`store.ts`, `App.tsx`, `Hud.tsx`, `ResultPanel.tsx`, `actions.ts`, `Editor.tsx`): kept minimal to respect the 1,355,000 B entry limit (raised by the owner).

**Spec:** `docs/superpowers/specs/2026-12-21-deploy-embed-design.md`

---

### Task 1: Subpath-safe build, offline worker & GitHub Pages workflow
**Files:**
- Modify: `vite.config.ts`, `public/sw.js`, `src/main.tsx`
- Create: `.github/workflows/deploy.yml`
- Test: verify `VITE_BASE=/goalie-sim/ npm run build` stamps `/goalie-sim/` into `dist/index.html` and `dist/sw.js`, and default `npm run build` still stamps `/`.
- Commit: `feat(m6): subpath-safe build, service worker, and GitHub Pages workflow`

### Task 2: Play-only embed mode & Copy embed button
**Files:**
- Modify: `src/ui/playEdit.ts` (`embedSnippet`), `src/ui/store.ts` (`embed`), `src/ui/App.tsx` (`?embed=1` check + error card), `src/ui/Hud.tsx` (embed title + `Open in Goalie Sim` link), `src/ui/ResultPanel.tsx` (`Try again`, hide `Save clip`), `src/ui/actions.ts` (`nextShot` -> `nextEmbedShot`, guard `openEditor`/`togglePause`), `src/ui/Editor.tsx` (`Copy embed` button)
- Create: `src/ui/embed.ts` (lazy runner)
- Tests: unit test for `embedSnippet` in `tests/ui/playEdit.test.ts` (or new `tests/ui/embed.test.ts`); e2e tests in `tests/e2e/embed.spec.ts` covering:
  1. Editor `Copy embed` produces valid `<iframe>` with `?embed=1#s=`.
  2. Opening `?embed=1#s=...` plays straight into the shot (no menu, HUD shows play name + `Open in Goalie Sim`, `Esc` and `Tab` blocked, `Try again` faces another shot, `Replay` works, no `Save clip`, does not save to history or overwrite saved play).
  3. Damaged or missing `#s=` in `?embed=1` shows error notice + `Open Goalie Sim` link.
- Check entry size < 1,354,000 B (stop and ask if over).
- Commit: `feat(m6): play-only embeddable scenarios and Copy embed`

### Task 3: Docs, full checks, and review
**Files:** `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`
- Run `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run e2e`, `npm run build`.
- Whole-branch review + fix pass.
- Commit: `docs(m6): static deploy and embeddable scenarios`
