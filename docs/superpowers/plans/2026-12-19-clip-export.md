# Clip Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Save clip" button that records the replay as the player set it, with a result caption, and shares or downloads it as a video.

**Architecture:** Pure helpers (`src/ui/clip.ts`: format, file name, caption) feed a lazy recorder chunk (`src/ui/clipRecorder.ts`) that restarts the replay, copies the WebGL canvas into a 2D canvas after each render via react-three-fiber's `addAfterEffect`, draws the caption, and records the 2D canvas with `MediaRecorder`. A tiny in-Canvas component (`src/render/ClipTap.tsx`) hands over the WebGL canvas. Store field `clip` drives the button, the REC badge and the Download fallback.

**Tech Stack:** TypeScript, React 19, @react-three/fiber, MediaRecorder, Web Share API, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-clip-export-design.md` (approved 2026-12-19).

## Global Constraints

- Client-only, no new dependency. Simulation and replays untouched.
- Nothing allocated per frame inside `useFrame` or the after-effect; the 2D canvas and context are created once per recording.
- Frame at most 1280 px wide, aspect kept. Bitrate 5 Mbps. Format: first supported of `video/mp4;codecs=avc1`, `video/mp4`, `video/webm;codecs=vp9`, `video/webm`.
- File name `goalie-sim-<outcome>-<yyyy-mm-dd-hhmm>.mp4|webm`.
- Caption bottom-left, white on a translucent dark strip; shot line from the first frame, outcome label (as the result panel: SAVE, GOAL, POST, CROSSBAR, MISS) added when the replay reaches its result; small `Goalie Sim` line. No logos, no claims about real goaltending.
- Stops 1 s (wall clock) after the replay's result appears. Esc (pause) or Next discards.
- Entry download (`dist/assets/index-*.js`) under 1,352,000 B; recorder code in its own chunk.

## Review Focus

1. Esc or Next mid-recording leaves nothing running (no recorder, no after-effect, no download). Test: Task 2 `clip: Esc discards`.
2. Pressing Save clip while a replay is already running restarts it and records from the start. Test: Task 2 presses `r`, then Save clip; the file still arrives.
3. A browser without `MediaRecorder` or `captureStream` shows no Save clip button. Test: Task 2 removes `window.MediaRecorder` with an init script and expects no button.
4. Low quality (no Finish pass) records too. Test: Task 2 runs the download test on Low as well.
5. Two clips in a row: the second works, the first's after-effect is gone. Test: Task 2 saves twice and gets two files.

---

### Task 1: Clip helpers

**Files:** Create `src/ui/clip.ts`. Test `tests/ui/clip.test.ts`.

**Interfaces — Produces:**
- `pickMime(isSupported: (t: string) => boolean): string | null`
- `clipFileName(outcome: Outcome, at: Date, mime: string): string` (local time; `.mp4` when mime starts `video/mp4`, else `.webm`)
- `clipCaption(r: { speedMph: number; shotType: ShotType }, outcome: Outcome | null): string` → `82 mph wrist shot`, or `SAVE · 82 mph wrist shot` when outcome is set.
- `CLIP = { maxWidth: 1280, bitrate: 5_000_000, tailMs: 1000 }`

- [ ] **Step 1: Write failing tests** `tests/ui/clip.test.ts`: `pickMime((t) => t.startsWith('video/webm'))` → `'video/webm;codecs=vp9'`; all supported → `'video/mp4;codecs=avc1'`; none → `null`. `clipFileName('save', new Date(2026, 11, 19, 9, 5), 'video/mp4')` → `'goalie-sim-save-2026-12-19-0905.mp4'`; with `'video/webm;codecs=vp9'` → `.webm`. `clipCaption({ speedMph: 81.6, shotType: 'wrist' }, null)` → `'82 mph wrist shot'`; with `'crossbar'` → `'CROSSBAR · 82 mph wrist shot'`.
- [ ] **Step 2: Run** `npx vitest run tests/ui/clip.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/ui/clip.ts` (no browser APIs; labels match `ResultPanel`'s `LABEL`).
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(m6): clip helpers (format, file name, caption)`.

### Task 2: Recorder, button, badge

**Files:** Create `src/ui/clipRecorder.ts` (lazy), `src/render/ClipTap.tsx`. Modify `src/render/Scene.tsx` (mount `<ClipTap />` inside `<Canvas>`), `src/ui/session.ts` (`glCanvas: HTMLCanvasElement | null`), `src/ui/store.ts` (`clip: 'idle' | 'rec' | 'ready'`, not persisted), `src/ui/ResultPanel.tsx`, `src/ui/Hud.tsx`. Test `tests/e2e/clip.spec.ts`.

**Interfaces:**
- Consumes: Task 1 exports.
- Produces: `saveClip(): Promise<void>` and `downloadClip(): void` from `src/ui/clipRecorder.ts`; `session.glCanvas`; store `clip`.

- [ ] **Step 1: Write failing e2e** `tests/e2e/clip.spec.ts` (desktop Chromium has no file share, so the file downloads):
  - `clip: saves a video file` — Face a shot; wait for `outcome`; click "Save clip"; `REC` badge visible; `page.waitForEvent('download', { timeout: 20_000 })`; `suggestedFilename()` matches `/^goalie-sim-(save|goal|post|crossbar|miss)-\d{4}-\d{2}-\d{2}-\d{4}\.(webm|mp4)$/`; saved file size > 20 KB; REC badge gone.
  - `clip: Low quality` — same with seeded `quality: 'low'`.
  - `clip: during a replay, and twice` — after the outcome press `r` (after the 1300 ms settle used in `mask.spec.ts`), then Save clip → a download; Save clip again → a second download.
  - `clip: Esc discards` — Save clip, wait 300 ms, press Escape; REC badge gone; no download within 4 s.
  - `clip: no button without MediaRecorder` — init script `delete window.MediaRecorder`; after the outcome, no "Save clip" button.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/clip.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `ClipTap`: `useThree((s) => s.gl)` and an effect setting `session.glCanvas = gl.domElement` (null on unmount).
  - Button in `ResultPanel` beside Replay, only when `'MediaRecorder' in window && 'captureStream' in HTMLCanvasElement.prototype`; label "Save clip", disabled while `clip === 'rec'`; onClick `import('./clipRecorder').then((m) => m.saveClip())`. When `clip === 'ready'`, a "Download clip" button calls `downloadClip()`.
  - `saveClip`: stop any earlier recording; `replay()` (restarts from its start); create the 2D canvas (width `min(CLIP.maxWidth, gl.width)`, height by aspect) and `MediaRecorder(canvas.captureStream(30), { mimeType, videoBitsPerSecond: CLIP.bitrate })`; `addAfterEffect` draws `gl` into it and the caption (outcome from the store's `replayResult`, shot from `result`); store `clip: 'rec'`. Subscribe to the store: `replayResult` set → stop after `CLIP.tailMs`; `replayActive` false or `panel === 'pause'` → discard. On stop: remove the after-effect, unsubscribe; if kept, build a `File`; `navigator.canShare?.({ files: [file] })` → `navigator.share({ files: [file] })` (on rejection set `clip: 'ready'`), else download (anchor + object URL, revoked after click) and set `clip: 'idle'`.
  - HUD: `REC` badge (`data-testid="clip-rec"`) when `clip === 'rec'`.
- [ ] **Step 4: Run** the clip e2e, then `npx playwright test tests/e2e/look.spec.ts tests/e2e/mask.spec.ts`. Read a screenshot taken while recording, and one frame of the clip (draw the downloaded file into a video element in the test page and screenshot it) to check the caption shows. Expected: pass.
- [ ] **Step 5: Commit** `feat(m6): save clip (record the replay with a caption, share or download)`.

### Task 3: Docs and checks

- [ ] FEATURES.md "Clip export, embeddable scenarios" → `[~]`: clip export built (Save clip records the replay as set, with a caption; MP4 where the browser can, else WebM; share sheet on phones, download elsewhere); embeddable scenarios not built (needs hosting). ARCHITECTURE.md: short "Clip export (Milestone 6, part 10)" section. CLAUDE.md current milestone: `Milestone 6 part 10: Clip export (approved 2026-12-19)`, built line parts 1-9.
- [ ] `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run e2e`, `npm run build` (entry under 1,352,000 B). Commit `docs(m6): clip export`.
