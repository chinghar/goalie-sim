# Clip export (Milestone 6 part 10) — design

**Status:** approved by the owner 2026-12-19 ("Approve design").

## Intent

The owner wants to **share saves with friends**. A clip is the replay **exactly as the player set it** (camera, speed, angle lines) with a short result line drawn in, saved as a video file that plays in messaging apps.

## Approaches considered

1. **Copy the view each frame onto a hidden 2D canvas, draw the caption, record that canvas** with the browser's built-in `MediaRecorder` (owner's pick, "Copy the view"). Real time, no dependency, 3D code untouched.
2. Record the WebGL canvas directly with the caption placed in the 3D scene: rejected, puts the caption in rendering code and on screen.
3. Encode frame by frame faster than real time (WebCodecs): rejected, needs an MP4 muxer dependency and the most code.

## Design

- **Start:** a "Save clip" button in the result panel, beside Replay (everywhere Replay shows: free play, drills, Daily Shootout, real games), shown only when the browser has `MediaRecorder` and `HTMLCanvasElement.captureStream`. It starts the replay from its usual start (1.5 s before release) with the current camera, speed and angle-line setting, and records it. Pressed during a running replay, it restarts the replay from its start and records that. *(builder's call)*
- **While recording:** the HUD shows a "REC" badge; the replay bar stays usable but changing camera or speed mid-clip simply records that change. Esc or Next stops and discards the clip.
- **Frames:** a small component inside the `<Canvas>` hands the recorder the WebGL canvas; after each render (react-three-fiber `addAfterEffect`, same animation frame, after every `useFrame` including Finish's composer pass on Medium/High, so the buffer holds the final image and `preserveDrawingBuffer` is not needed), draw the WebGL canvas into a 2D canvas scaled to at most 1280 px wide (keeping aspect), then the caption. Only the 2D canvas is captured (`captureStream`); the render canvas is left alone. The 2D canvas and its context are created once per recording, not per frame.
- **Caption:** bottom-left, white text on a translucent dark strip. From the first frame it shows the shot (`82 mph wrist shot`, from the original result: replays are exact); the outcome label (`SAVE`, as the result panel shows it) is added in front when the replay reaches its result, so friends see the reveal. A small `Goalie Sim` line. *(builder's call)* No logos, no claims about real goaltending.
- **End:** recording stops 1 s (wall clock) after the replay's result appears.
- **Format:** the first supported of `video/mp4;codecs=avc1`, `video/mp4`, `video/webm;codecs=vp9`, `video/webm`; file named `goalie-sim-<outcome>-<yyyy-mm-dd-hhmm>.mp4|webm`; bitrate 5 Mbps.
- **Send:** if `navigator.canShare({ files })` is true, open the system share sheet; otherwise download the file. If sharing is cancelled, offer a Download button instead.
- **Testing:** the headless e2e checks a WebM file (H.264 may be missing there): non-empty, video type, about the expected length. *(builder's call)*
- **Loading:** the recorder code is a separate chunk loaded when "Save clip" is pressed. Entry download (`dist/assets/index-*.js`, raw bytes, JS only; checked by the build step, not by code) stays under 1,352,000 B (raised from 1,350,000 by the owner on 2026-12-19, "Raise to 1,352,000").

## Non-goals

Editing, trimming or multiple angles in one clip; audio in the clip; uploading or hosting clips; embeddable scenarios.

## Constraints

Client-only, no new dependency. Simulation and replays untouched. Nothing allocated per frame inside `useFrame` or the after-effect.

## Left to the builder

Exact button styling and badge placement, caption font size relative to the 1280 px frame, how the e2e test checks the produced file (size, type, duration).
