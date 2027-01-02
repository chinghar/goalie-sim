# Features

Checklist of every planned feature, grouped by milestone. Milestone 1 is built. Milestone 2 is built (approved by the owner on 2026-12-17). Milestone 3 is built (approved 2026-12-17). Milestone 4 is built (approved 2026-12-17), client-only; Milestone 5 is built (approved 2026-12-17). Milestone 6 part 1, the Broadcast look, is built (approved 2026-12-18); the rest of Milestone 6 is not started.

## Milestone 1: Core Simulator (built)

- [x] First-person camera at eye height, with goalie height adjustable from 5'0" to 6'8" (the camera behind the goalie never sits lower than for 6'1", so the crossbar stays clear of a short goalie)
- [x] Stances: standing, crouch, butterfly, post play. Each changes eye level and net coverage.
- [x] Regulation rink, lines, crease, net, and boards
- [x] Visible pads, glove, blocker, and stick, built from simple geometry
- [x] One animated shooter built from simple geometry, left- or right-handed, with a readable windup and release
- [x] Shot types: wrist, snap, slap, backhand. Each has its own windup time and speed range.
- [x] Adjustable shot speed, release point, and target
- [x] Save, goal, post, crossbar, and miss detection
- [x] Presets: point shot, slot shot, breakaway
- [x] Free play and repeat-shot drill
- [x] Three difficulty levels and slow motion at 0.25x and 0.5x
- [x] Instant replay from goalie, shooter, and overhead cameras
- [x] Result panel: outcome, shot speed, shot location on the net, first reaction time
- [x] Sounds for stick, puck, post, and skates, synthesized with Web Audio
- [x] Playable with no signup, with a controls tutorial that waits for the player
- [x] Low, medium, and high graphics settings
- [x] Input-lag calibration, with the offset applied to displayed reaction times
- [x] Visual style: clean, cold arena lighting, high puck-to-ice contrast, minimal HUD that never covers the shooter or net
- [x] Added at owner request: hold F to look down, so pads and stick are visible in first person (removed in part 66)

## Milestone 2: Training and Stats (built)

Build order: (A) shot variety and puck physics, (B) stats and history, (C) replay analysis and feedback, (D) drills and modes, (E) gamepad and touch.

Decisions (no acceptance criteria were given, so these are the working definitions):
- Expected goals (xG) comes from a small model inside this simulator (distance, angle, shot type, traffic, puck motion). It is labelled as a sim estimate, not real-world data. Goals saved above expected = sum of xG minus goals allowed.
- A save now produces an equipment-based rebound. A save is still "the goalie touched it first"; a rebound that goes in counts as a goal.
- Stats and history live in the browser (localStorage). Export is JSON and CSV download. No backend.
- The daily challenge seed comes from the UTC date, so it is the same for everyone on that day, with no server.


- [x] Save percentage by net zone, shot type, distance, screen, and side
- [x] Reaction and anticipation trends, goals saved above expected, session history, data export
- [x] Shot-reading drill: view freezes or blacks out at release and the user predicts the location
- [x] Angle and depth drill, puck tracking through traffic
- [x] Adaptive difficulty targeting weak spots, warm-up routines, daily challenges
- [x] Puck's-eye view, angle lines, net coverage percentage, suggested position comparison
- [x] Feedback separating late reactions, bad reads, and bad positioning
- [x] One-timers, spin, wobbling and knuckling pucks, deflections, tips, screens, equipment-based rebounds, board and ice bounces
- [x] Simple "pick the save" mode for beginners
- [x] Gamepad and touch controls

## Milestone 3: Scenario Creator (built)

Build order: (A) scripted plays in the simulation (skater paths, passes, pass-or-shoot, dekes, fakes, defenders, rebounds, shooter skill and tendencies, the six presets), (B) the top-down editor, timeline, randomization, templates, remix, instant switch and share links, (C) text-to-scenario and import of shot-location data.

Decisions (no acceptance criteria were given, so these are the working definitions):
- A play is optional data on the scenario. Scenarios without one behave exactly as in Milestone 2, so old replays still match.
- Skaters move along scripted paths. Defenders either follow a path or do a job: block the shot, cover the passing lane, or stand in front of the net. Skaters hold still while the puck is in flight, except rebound shooters, who go to the puck.
- Text-to-scenario is a keyword parser in the browser (no language model, no server). It understands the preset names, shot types, locations, targets and a few modifiers.
- "Recreation from game clips" is limited to imported shot-location data (CSV or JSON of positions, shot types and speeds). Reading video is not built: it needs a server or new dependencies.
- Share links put the whole scenario in the URL hash. Nothing is stored on a server.

- [x] Top-down rink editor: drag players, draw skating and passing paths, place the shot
- [x] Instant switch between editor and goalie view
- [x] Save and share by link, with the scenario encoded in the URL
- [x] Timeline for passes, screens, and releases
- [x] Randomization ranges, templates, remixing
- [x] 2-on-1, power play, cross-ice pass, wraparound, net-front scramble, and shootout presets
- [x] Dekes, fakes, pass-or-shoot decisions
- [x] Defenders who block shots, screen, or take away lanes
- [x] Shooter tendencies and skill levels
- [x] Text-to-scenario (keyword parser in the browser)
- [x] Scenario recreation from game clips or shot-location data (shot-location data only: CSV or JSON import; game clips are not read)

## Milestone 4: Daily Shootout (built, client-only)

Owner's decisions (2026-12-17): build client-only, with no backend, database or login. Real shootout data may be fetched by a local script from the unofficial endpoint and committed as processed JSON; the browser never calls it.

Decisions (no acceptance criteria were given, so these are the working definitions):
- The player is the home goalie and faces the away team's real shooters, in the real order. The home team's attempts keep their real results. If the player's results push the shootout past the real number of rounds, shooters repeat in order and the home team's extra shots score from the day's seed (33%).
- Real attempts with no shot ("failed shot attempt") are shown as no shot and are not faced.
- Each shot is a single-skater play from center ice to the real release spot, with the real shot type; backhand-type attempts (backhand, wraparound, between the legs, cradle) deke first. Real misses are aimed where they went (wide, post, crossbar, over). The skating path is simulated: the endpoint has no tracking for shootout attempts (the goal replay link returned 403 and was not used).
- The day changes at midnight UTC. Everyone gets the same game and the same per-shot seeds.
- Results, input logs, streaks and guesses are kept in this browser (localStorage). Streaks count only shootouts finished on their own day.

- [x] One real NHL shootout per day, identical for everyone, with a reset countdown
- [x] Real shooter order, handedness, shot types, and results
- [x] Three rounds, then sudden death
- [x] One attempt per shot, with practice unlocked afterward (leaving or reloading mid-shot counts as a goal)
- [x] User's results compared with the real goalie's
- [x] Spoiler-free emoji share card
- [x] Shooter scouting cards (from the other shootouts in the data), guess-the-game bonus, streaks
- [ ] Percentile rank, friend leaderboards: not built (need a server)
- [x] Archive, themed days (Marathon Monday, Backhand Wednesday, Goalie Duel Friday)
- [ ] Crowd-based difficulty rating: not built (needs a server)
- [~] Server-side score checking by re-running the input log: the check is written (`verifyShootout` in `src/shootout/daily.ts`, no browser APIs) and tested; no server runs it
- [ ] Separate leaderboards for mouse, touch, controller, and VR: not built (need a server). The device is recorded with each local result.
- [x] Admin tool to review and fix scenarios before publishing, with several weeks queued and offseason coverage: `scripts/shootouts.mjs` (local script: fetch, review, reprocess with `data/shootout-overrides.json`, schedule)
- [x] Data notes: real responses were fetched and inspected before the design. Processed copies are committed in `src/shootout/data/`; the browser never calls the endpoint. Shootout goals have no usable tracking data.

## Milestone 5: Real Game Scenarios (removed in Milestone 6 part 48)

The mode replayed segments of real NHL games. The owner removed it on 2026-12-28 because it was hard to use. The Daily Shootout (Milestone 4) stays. Records players saved are left in their browsers under `goalie-sim-realgames`; nothing reads them.

## Milestone 6: Platform and Expansion

- [~] Accounts, cloud saves, full-game mode: Full game (main menu) plays a made-up game with at least 5 shots on goal in each of three periods (14-17 shots before the opponent's strength is counted, and a few more only when a period is short), with an opponent power play, your team scoring between your shots, intermission cards, a 2-minute 3-on-3 overtime and then a shootout on a tie, and a win or loss; it is saved after every shot (Continue game) and keeps a win-loss record in this browser. Accounts and cloud saves are not built (they need a server).
- [~] Head-to-head on identical shots, shooter vs. goalie multiplayer: Challenge a friend (main menu) plays 10 deterministic shots at full speed and packs your results into a `#c=` link; friends who open it face the same 10 shots, see a shot-by-shot comparison strip and a ranked table, and can send it on to build a chain of up to 8 players (links only reach friends once the site is hosted). Live online play and shooter-vs-goalie multiplayer are not built (they need a server).
- [ ] Coach accounts, assigned drills, timestamped notes, team dashboards
- [x] Clip export, embeddable scenarios: Save clip (result panel) records the replay as set (camera, speed, angle lines) with a caption (shot, then the result), as MP4 where the browser can and WebM otherwise; on phones a "Share clip" button opens the share sheet (with "Download clip" beside it), elsewhere the file downloads. Copy embed (Scenario creator) copies a play-only `<iframe>` (`?embed=1#s=...`) that opens straight into the scenario with Replay, Try again and an "Open in Goalie Sim" link, without saving to history; GitHub Pages workflow deploys `dist/` with a subpath-safe build and service worker.
- [x] Pads, mask, and jersey designer with original designs (Settings > Gear…: four original presets, a 12-colour palette for main, trim, accent, mask and chest, plain or striped pads; saved in the browser)
- [x] Mask cage overlay, peripheral vision, focus blur, separate head tracking: Mask view (Settings) draws out-of-focus cage bars and a mask rim over the goalie camera with a clear centre, and softens the edges on Medium and High. Head tracking (experimental, Settings) uses your webcam locally to shift eye lean and head yaw/pitch independently of glove aim, with a Strength slider and Recenter button.
- [x] Rink, lighting, crowd, and ice wear options: four generic arena presets on Medium and High (Pro arena, Old barn, Practice rink, Night game) change colours, light, crowd size, crowd noise and ice wear; Rotate picks one each time the game opens. The broadcast look underneath: arena, lighting, crowd, ice wear, jointed players with a hockey stride, shaped goalie gear.
- [x] Visual overhaul (part 23, rendering only, Medium and High): new lighting, shadows and finish; sculpted goalie and skaters with faces, numbers and layered gear; smooth ice lines with skate marks and reflections; woven net; wrap-around fictional ads and clearer glass; a varied, lit crowd with suites, an LED ribbon, roof steel and a scoreboard; soft snow spray and goal-light glow. Low is unchanged.
- [x] Menu redesign (part 24): a full-screen title view of the goalie with every action in one bottom deck; a scorebug-style Continue card leads when a game is saved; Quick setup and four groups of game modes (Play, Situations, Daily and real, Create and learn) open as trays, with Quick setup and Shot setup moving the camera to show the skaters; matchup picker and abandon-game prompt are proper dialogs; settings panels are side sheets; the camera sweeps from the menu into the shot; menus work with mouse, touch, keyboard arrows and gamepad
- [x] Performance pass (part 25): the menu can be used almost at once and the page no longer freezes for half a second while loading, because players and gear are sculpted on background threads and shaders compile ahead; Medium also draws about 5% faster. The picture is the same.
- [x] Living net (part 26): when a puck goes in, the netting stretches into a pocket where it hits, a wave runs through the cords, the net swings back and settles, and the puck drops down the mesh and stays in the net. Harder shots stretch it further. Works at both nets, in slow-motion replays and on every quality; with reduced motion the net stays still. The hard boundary is unchanged.
- [x] Ratings, boards and game start (part 27): team ratings show from 75 to 99 instead of going above 100. The boards and glass deaden the puck: a head-on hit keeps 42% of its speed, and a rim still comes out of the corner. Entering play from a menu or another screen fades into the arena, settles the camera and counts 3-2-1 before anything moves; Space, Enter, a click, a tap or a gamepad button skips it, and pausing or leaving the browser tab starts it again. Next shot, replays and the tutorial have no count.
- [x] Phone play and first-time help (part 28): on an upright phone the move stick is no longer under the buttons, every touch control is in reach from 320 px wide, and touch gets a Poke button. The controls tutorial teaches and notices the controls in use (touch, gamepad or keyboard), and the start count names the main keys or gamepad controls. The scenario creator is one scrolling column on narrow screens, the result shows the net beside its numbers, and calibration, Daily Shootout and empty Stats fit a phone.
- [x] Overtime you play (part 29): 3-on-3 overtime opens with you in goal, and Broadcast Cam lets the computer play it while you watch. The glove button, mouse aim, touch and VR hands work there as in every other mode. The computer goalie no longer mixes up left and right. The score bar fits phones, the end card says how many shots you stopped, and Next is a rematch once there is a winner. The tutorial, start count and phone hint now name the glove button when it controls the hands (the default) and the mouse, drag or right stick when Settings gives them the hands.
- [x] Fairer overtime (part 30): a goalie who plays well wins about half of 3-on-3 overtimes at every difficulty, up from about a third. The team that wins the opening faceoff takes the puck back and sets up first, so goals in the first 5 seconds almost never happen. The far goalie now needs a moment to react to a shot, like a person, and stops loose pucks that used to slide in past them. Long shots are harder to place, and nobody passes back across their own net.
- [x] A full game you can win (part 31): every shot you face is a real scoring chance, so 28-34 of them with three power plays beat even a good goalie about 7 to 11 times. A game is now about 14-22 shots, depending on the opponent, with one power play, and your team scores about 4.5 instead of 3. A goalie who plays well wins roughly 6 in 10 at Youth and Junior, half at College and 4 in 10 at Pro; one who stands still loses. The score strip names the 5v4 penalty kill and 6v5 empty net, and results say "from the left side" instead of "PP_L".
- [x] Real games you can read (part 32): list rows show the matchup, a written date, the time left, the number of shots and the situation in words instead of codes such as "EV". A list longer than 50 says how many there are. The briefing offers only objectives that can be both met and missed: most segments are one shot, where "Allow at most one" could not fail, and in 9 of 10 the real goalie allowed nothing, so "Beat the real result" could not succeed. Each objective is explained in a line, and a Goalie Gauntlet starts on beating the real goalie when that is possible. The result of a shot names the real shooter instead of "S", and the results table fits a phone in Replay and Live, with a readable link to the real goal; a made-up shot in Live says "Simulated" under the shooter. Drills say "1 save", not "1 saves".
- [x] Replays and results on phones (part 33): the replay camera, slow-motion and angle-line buttons used to run off an upright phone and sit under the result on a sideways one, in every mode. They now wrap under the label upright and sit along the bottom sideways. The buttons of a result stay in reach sideways, where the touch controls step aside for it and leave only Pause. The label at the top no longer runs under the result, the hint about the glove goes once the shot is over, and the full game's start button fits a 320 px phone.
- [x] Full game score cards (part 34): the cards between periods and at the end show the score on one line, with shots and saves below it. The strip at the top used to run on into the next period (its clock, and any goal scored before its first shot) while the card said the last one was over, and it disappeared at the end; it now agrees with the card. A shootout shows its own score next to the game's, which its goals no longer change. On touch screens the cards sit where the result does, clear of the controls. Shot reading and Pick the save stop at the release, so their results no longer show a reaction time.
- [x] Daily Shootout you can follow (part 35): facing a shot used to say only "One attempt". The strip at the top now has the round, the shooter's name and the score; the result names the shooter, says what your own next shooter did, and says who won after the last shot. A finished warm-up or daily routine used to leave its "done" box over the next full game or challenge, and offered a Next button that quietly restarted it: both are gone. The challenge table marks your row, and shows "None" when nobody reacted instead of 1000 ms. After a shot in an archived day, the screen stays on that day instead of jumping to today's shootout.
- [x] Know why it went in (part 36): the result of a goal says why in one line (out of position and by how much, moved the wrong way, dropped under a higher shot, too late, rebound, tipped, off you and in, or a good shot). The game worked this out before but part 24 had taken it off the screen, and it counted the glove key as a move the wrong way and blamed tips and rebounds on your position; both are fixed. Stats has "Why goals went in" for the last 50 goals, with a button to the drill for the most common reason that has one. Goals saved before this part are left out of that list. A shot stopped by a defender says BLOCKED instead of MISS.
- [x] The shot you picked (part 37): the Slot, Point and One-timer setups used to play nearly the same (about 1 Slot shot in 5 came from the slot, 1 One-timer in 4 was one, all from about 35 ft). Now a Slot shot is released within 30 ft and 45 degrees of the net, a Point shot from 34 ft or more, and a One-timer is always a one-timer. The Traffic choice is kept too: a screen used to happen in about a third of the shots that asked for one, the Tracking drill's included. A screen in front of a close Slot shot is rare, so that pair may give a longer shot. A breakaway has nobody to screen it. It covers free play, repeat, warm-up, adaptive, shot reading, tracking and pick the save. Angle and depth keeps shots from all over the zone; the Daily challenge, friend challenges, full games and saved replays are unchanged.
- [x] Drills that teach the right thing (part 38): in Pick the save the hands used to go to one fixed spot, so on Slot shots the best pick was no better than always choosing Butterfly, and on breakaways it was much worse. The goalie now drops and the hand follows the puck for the part of the pick (side, height) that was right; the part that was wrong goes there anyway. Of the shots that beat a goalie who does nothing, the best pick stops about 9 in 10. Shot reading and Pick the save have no screen or tip unless the Traffic setting asks for one, so the answer can be read at the release. Angle and depth gives the position score and what was off on every shot. The top strip names the setup and difficulty of the shot being faced instead of the menu's. Drill lines no longer show up in friend challenges and games.
- [x] A level that fits you (part 39): new players started at College, where a test goalie with a beginner's reaction time (350 ms, no repositioning) stopped about 1 shot in 4. They now start at Junior (about 4 in 10); a difficulty that was saved before stays. In free play, after every 10 shots on net at one difficulty, 3 saves or fewer offer the next easier level and 9 or more the next harder one, with one button on the result. Nothing changes unless the player presses it. The Daily challenge strip no longer names a setup, because its shots do not have to match one.
- [x] The game's level (part 40): a full game and 3-on-3 overtime silently used the free play difficulty, which decides the game: over 40 simulated games per level, a test goalie that reacts in 230 ms from a good position won 90% at Youth, 60% at Junior and 10% at College and Pro. The matchup dialog now has a difficulty choice (the same setting as free play), the final card names the level, and Rematch keeps it. In the Warm-up routine, the Daily challenge and imported shots, the strip counts the shot on screen (it said 2/10 on the result of shot 1) and no longer shows a second shot number.
- [x] Stats for your level (part 41): Stats mixed every difficulty, so moving up a level looked like getting worse (a test goalie stopped 86% of Slot shots at Youth and 47% at College). With shots at two or more levels, the Stats screen has a level choice that applies to everything on it; exports and Clear history still cover all shots. A friend challenge silently used the free play level: the menu, the strip and the final card now name it.
- [x] Rows that tell the story (part 42): Real games rows looked nearly the same, and the latest game opened on seven Hard rows in a jumbled order. Each segment row now also gives its best chance (distance, shot type, rush, faceoff or rebound) and what the real goalie allowed. The latest games list runs in the order the game was played; the other lists keep their order.
- [x] A tutorial that answers (part 43): the Controls tutorial missed quick taps (5 of 8 on the live site), ran on behind the pause menu and gave no sign that a step was done. It now counts every press the game itself saw, says "Got it", stops while paused, and has a seventh step for the poke check. Still under 60 seconds. Gamepads had no poke button and the hint named keyboard keys: R3 now pokes (it can be remapped), and the hint names the pad's buttons.
- [x] A site that introduces itself (part 44): the page had no icon (every visit logged a missing file), description or link preview, though challenges and plays are shared as links. It now has an icon, a preview picture and text for shared links, and a manifest, so a phone can add it to the home screen and open it without browser bars.
- [x] A challenge worth answering (part 45): the invite read "10 shots, Pro, Junior" and called an unnamed sender "Player", with the game's buttons showing around it, and the final card was a dead end. The invite now names one level and calls an unnamed sender a friend, only the card can be pressed, the shared message gives your score, and Challenge back starts 10 new shots at the same level. Links and shots are unchanged.
- [x] Say the shot you faced (part 46): the result named the play a shot was planned as, not the shot: of 250 simulated Slot shots, 62 were called "Wraparound" and all of those came from 20 to 28 ft out, and shooters showed as codes such as "LD". It now says how and from where the shot was taken ("Backhand from the slot", "One-timer from the point, off a cross-ice pass") and names a play only when the shot was one. Real shooters keep their names. Shots and scoring are unchanged.
- [x] Pick a drill and start it (part 47): on phones Quick setup covered Face a shot, so a drill could be picked there but not started, and six modes showed a Shot or Difficulty choice they ignore. The phone sheet now has its own Face a shot button, only the choices a mode uses are shown, and the menu line names only those ("Warm-up routine", not "Warm-up routine, Slot, Junior"). The drills are unchanged.
- [x] Real games removed (part 48): the mode was hard to use, so its screens, data (4.7 MB) and script are gone. The menu's "Daily and real" tile is now "Daily Shootout" and opens the shootout directly.
- [x] Skating that looks the same everywhere (part 49): skating moved with the drawn frames, so the same play looked different at 30 and 120 frames a second and in slow motion, legs in 3-on-3 overtime never moved, players on Low slid on still legs, and a skater who eased off a little glided on at full speed. Every skater now follows the simulation's own clock through one shared path in every mode, replay, speed and graphics level. Legs take strides that match the ice covered, joints never snap, and hips turn so the skates run along the ice. The far goalie holds still during a pause, slows down in slow motion, and drops into a butterfly in overtime instead of sinking into the ice. Player paths and shots are unchanged.
- [x] A longer controls tutorial that is easier to follow (part 50): steps used to move on after 9 seconds whatever the player did, and some taught three controls at once. It now has 13 steps of one control each, then three slow practice shots (glove, butterfly, moving across), then a card with every control. Only the player moves it on: a clearer hint comes after 8 seconds, "Got it" stays for 1.5, and Back, Skip this step and Skip tutorial are always there (for a gamepad, in the pause menu). It uses the player's own keys, lights up the real button on touch screens, explains each hockey word once, and reads out on a screen reader. Practice shots stay out of Stats.
- [x] A scenario creator you can rely on (part 51): typing -5 over 62 in a number box gave 625, messages such as "Saved" showed off the screen on phones, the dots were 4 to 9 px wide there, and loading, remixing or describing a play threw away the last one for good. Number boxes now take what you type, messages stay in view, a finger takes the nearest dot without it jumping, and Undo and Redo (also Ctrl+Z, or Cmd+Z on a Mac) reach back 100 steps, even after facing the play. "Watch the play" moves the skaters on the map up to the shot. Share links and saved plays are unchanged.
- [x] The goalie and gear up close (part 52): the black post of a neck, pipe legs and gaps are gone (jersey tail, padded pants, collar, calf wraps). The glove has a laced pocket, web, finger stalls and cuff strap; the blocker has bound edges, finger rolls and a cuff; the mask has a cat-eye cage and air slots. Seams are drawn in the shader from a signed distance stored on each vertex, so stitching costs no triangles. Jersey knit, pad leather, lacquered mask, bare steel and cloth tape now catch light differently, with faint puck marks. Outer sizes still equal the simulation's boxes
- [x] Low quality is the same game (part 53): box players, a box goalie and a black void are gone. Low draws the real sculpted players and gear on a coarser grid in one plain material, inside a cheap arena with ads, glass, a painted crowd, suites, a lit roof and a scoreboard. No bloom, mirrors or shadow maps; soft blob shadows. At every quality the arena is now built while the players are still being sculpted, so Medium and High load sooner
- [x] Skaters and crowd (part 54): faces have shaded eye sockets, lids, lips, brows and stubble or beards behind a fitted smoked visor; jerseys crease from the armpits and gather at the waist; pants, gloves and boots have sewn panels; everyone wears a neck guard. Skin tone, height above the waist and build vary a little by jersey number, always the same, with skates, stride and stick unchanged. In the stands about half wear faded team shirts and the rest coats, with caps, long hair, turned heads, slouching, and some empty seats, all dimmer so the play stands out
- [x] Ice and light (part 55): brighter, colder ice with clearer blade scratches, and shaved snow around the crease, posts and boards. Medium ice reflects the boards and has soft reflections of players and posts (Low has the players and posts only); High keeps its real mirror image. A stronger cool rim light, darker contact shadows, less vignette and gentler contrast. The upper stands on Medium and High are lit well enough to see the crowd to the back row.
- [x] One visual style (part 56): every screen shares the main menu's look. One set of colors, type sizes and spacing; one design each for main, secondary and small buttons, choice tracks, sliders, checkboxes, dropdowns, number boxes, key caps, tables and panels, with clear hover, pressed, selected, focused and disabled looks. The typewriter font and the blue gradients are gone.
- [x] Menus and full screens (part 57): Settings, Controls and Shot setup are grouped under headings, with keys drawn as key caps. Stats opens with a large save percentage, a net heat map and thin bars beside the numbers, and has its own empty screen. The Daily Shootout, challenges, full game setup and scoreboard are score graphics with generic team crests in place of the league's logos. The scenario creator has a larger rink, a highlighted skater and buttons grouped by purpose. New share image.
- [x] In-game graphics and motion (part 58): a quieter touch-button set, a score strip with large digits, and a result card that leads with the outcome, then the reason, then the shot. The net picture's side names sit under the ice line, clear of the puck. Countdown digits, outcomes and scores land in under 300 ms; panels, trays and dialogs open and close with a short fade and slide, and none of it holds up play or a button. Reduced motion gives plain cuts.
- [x] Sharper players and gear (part 59): the catching glove has an open top closed by a laced web instead of a solid box with a hole, at the same size. The mask's cage is a touch thicker, so it no longer breaks into specks. Shapes drop the triangles flat areas do not need (meshoptimizer, bundled with Three.js), so Medium and High load a little faster and Low has no more holes in its glove and blocker.
- [x] Richer surfaces (part 60, Medium and High): pads, glove and blocker are creased, pebbled leather with puck smears, jerseys have soft pulled creases, and the ice has thin curved blade cuts that catch the light and lumpy snow by the boards. Each surface comes from one height map, which gives its bumps, shine and shading together. The noise is adapted from FastNoise Lite (MIT). Low keeps its plain look.
- [x] Better effects (part 61, Medium and High): stops and hard cuts throw a fan of flakes and a low cloud that settles. Posts throw short stretched sparks. Pad, glove and blocker saves each have their own small burst. A goal shakes snow off the bar and lights the snow and glass red. Every particle is one draw call, stays clear of the puck, and is off with reduced motion.
- [x] Arena light and replay camera (part 62): the stands and roof are lifted out of black, and the light shafts are softer. Every pad and skate has its own tight shadow that goes as it lifts. The Low crowd has faces. On High, replays (all but overhead) blur the background past the puck, shooter, goalie and net, and never the players in front.
- [x] Smoother body motion (part 63): tried and dropped. Springs on skaters' torso, head and jersey left feet, stick and puck exact, but in slow motion the body looked the same and the top arm's elbow stuck out at the release.
- [x] Replay blur, living faces and snow with depth (part 64): on High, replays (every camera) streak whatever moves across the picture, as a broadcast camera does: the background when the camera pans, and each player as they skate. The puck and your own gloves stay sharp, the shooter keeps under half of the streak, and an impact's shake never smears. It is off in live play, with reduced motion and with steady camera. On Medium and High, light passes through skin and comes out warmer, and eyes catch the arena lamps. Snow by the boards and round the crease is a deeper bank, white on top and blue in its hollows.
- [x] Overtime in a full game (part 65): a tie after three periods used to go straight to the shootout. It now goes to 2 minutes of 3-on-3 overtime with you in goal, at the game's own difficulty: the next goal wins, and if nobody scores the shootout follows. The clock counts down, shots you face count in the game's totals, and the final card and score strip say OT. An overtime left halfway starts again on Continue. Over 200 simulated overtimes per difficulty with a goalie who plays well, 12-28% reached the shootout. A game left on its last result now shows its final card on Continue. Utah is the Mammoth.
- [x] Look down and Poke check removed (part 66): the owner found both glitchy. Their keys (F, X, right-click), gamepad buttons, touch buttons, tutorial steps and Settings rows are gone, and the keys are free to use for something else. The simulation still understands them, so Daily Shootout attempts saved with them replay the same.
- [x] New skating engine (part 67): tried and dropped. Skaters moved by leg pushes and edges, with the body drawn from the same numbers. It was live for a short time on 2026-12-30; the owner preferred the old skating. The code is in commit `cb30400`.
- [x] Full right (part 68, asked for by a player): Settings has "Catching hand", Left (default) or Right. Right puts the glove on the right hand and the stick and blocker on the left, in every mode and camera. The controls do not flip: left is still left. Rebounds off the blocker go to its own side, "glove high" shooters aim at the real glove, and every other shot is the same for both hands. Words, net diagrams, drills and stats say glove side and blocker side for the hand the shot was played with; older shots and Daily Shootout attempts count as left. Computer goalies catch left.
- [x] Fix: skaters no longer jump sideways (up to a foot or more in one tick) when a play starts with two of them overlapping, or when a loose puck starts after they drifted together. They start apart, and a pair that is too close eases apart.
- [x] Play goes on after a save or goal, and controls stay on screen (part 69, from a player's comment):
  - After the result, skaters turn and head up the ice and the puck keeps moving, instead of everything freezing. It starts once the result is set, so it changes no result or replay.
  - Full game: the clock runs on to the next shot, your team's goals land in that gap with a horn, and the next shot starts by itself after 7 seconds. Next shot (N) skips ahead, a pause holds it, and watching a replay leaves the next shot waiting for you. Period breaks still wait for a button. Settings can turn it off.
  - A list of controls stays on screen during play with a keyboard or gamepad, showing your own keys. H or the button hides it, and that is remembered.
  - The arrow keys also move the goalie, away from Space. Saved layouts get them unless that move or that arrow was changed.
  - Left out: a separate solo warm-up (the Controls tutorial already lets you try every control with nobody shooting) and a tip jar.
- [x] Players stay out of the crease (part 70), asked for by a player: before, skaters stood in the painted crease in about 7 of 10 full-game shots. Now they stop just outside it (`creaseRoomFt`), slide around its edge, and nobody is pushed or glides into it. Only a player going for a puck that is in the crease may enter, and they skate back out after. The same rule covers full games, drills, plays, overtime and the seconds after a result. Shots of old challenge links would differ, so those links now say they are from an older version.
- [x] Live play after the result (part 71), asked for by the owner: before, everyone skated to the other end. The result itself never changes, and nobody shoots.
  - A loose puck: both teams play on five a side with overtime's skating, passing, stick work and speeds. Whoever can reach the puck first goes for it, the others take places around it, and the puck changes hands. The player's team turns back with a puck it wins before it breaks out, so play stays closer to the player's net.
  - A whistle: the skaters coast, then line up for a faceoff at the nearest dot. The goalie keeps the puck.
  - A goal against: the scorer glides out of the crease area with both arms up and the teammates gather around them, tap gloves and hop (no hopping with reduced motion). After about four seconds they skate off. The player's team drops its heads and drifts away. The overtime winner gets the same celebration, whichever team scores.
  - A lone skater (breakaway drills, shootouts) still just skates off up the ice.
- [x] Fast forward, faceoffs and celebrations by the boards (part 72), asked for by the owner. No result changes.
  - Full game: Fast forward replaces the "Next shot in 7" countdown. Left alone, play goes on and works its way into the next shot, which starts from where everyone is, without a cut. That takes about 12 to 25 seconds, longest after a goal. Fast forward (N) runs it 8 times faster, and pressed again it skips the rest. With reduced motion it skips at once. The end of a period and the shootout have no next shot to lead into, so their break still lasts 7 seconds.
  - The game clock stands still from a whistle or a goal to the faceoff, then runs on to the next shot's time.
  - A covered or caught puck: everyone skates to the nearest dot and the puck is dropped 3 seconds after the save. One center wins it back and play goes on.
  - A goal against: the scorer goes to the nearer side boards and the teammates gather there for 6 seconds, with a light from the roof on the scorer. The goalie turns to watch. Then there is a faceoff at center ice. The overtime winner gets the same spot and light. This replaces the celebration in front of the net from part 71.
  - A player who is sent off skates toward the penalty box. One who comes back on appears a little up the ice from their place.
- [x] Three seconds with the goalie after a fast forward (part 73), asked for by the owner. The prompt it was built from is [here](superpowers/plans/2026-12-31-shot-after-fast-forward.md). No result changes.
  - Fast forward ends early enough that the next shot is released at least 3 seconds after the player has the goalie again (`shotAfterS`). Play carries on meanwhile. Pressed again it goes straight to that moment, and no further. Before, most shots came 1 to 3 seconds after it.
  - The goalie glides back in front of the net as the fast forward begins. What the player then does with those seconds is kept as the shot starts, and in its replay.
  - The last result leaves the screen for those seconds, so a phone shows the goalie's controls.
  - The picture no longer fades in from black where play runs on into the next shot, only where it is cut.
- [x] Continuous play is a choice (part 74), asked for by the owner: Settings has "Continuous play", off for everyone until they turn it on. It replaces "next shot by itself" from part 69.
  - Off: after a save or goal the next shot waits for the Next shot button (N). Since part 78 everything also stops meanwhile.
  - On: play carries on into the next shot, with Fast forward, as in parts 72 and 73.
  - Either way the shot comes at least 3 seconds after the button: pressed after a result, a replay or a period break, it opens on play leading into the shot. A shot from the menu keeps its 3, 2, 1.
- [x] Your team's goals on the ice, and the walk to the bench (part 75), asked for by the owner. No result changes: when your team scores is still decided by the game's plan.
  - Your team takes the puck up the ice, passes and shoots it into the far net. The score, the note, the horn, the far goal light and the celebration all come as the puck goes in. The clock stops there until the faceoff.
  - Next shot or Fast forward with a goal still to come goes to 3 seconds before it, shows it, and moves on by itself 4 seconds later. This includes goals after the last shot of a period or of the game, and before the first shot of a period.
  - Shootout: your team's shooter comes off the bench, goes in alone and scores or is stopped, before the score counts it.
  - When the game is over (after three periods, overtime or a shootout) both teams and both goalies skate to their benches and climb over the boards, after any celebration. The camera stays at the net.
  - After any goal, in every mode, the horn ends after 4 seconds and the crowd settles down slowly until nobody is celebrating after 5.
- [x] Clock, periods and normal speed after Next shot (part 77), asked for by the owner after an audit of whole games. No shot result changes.
  - After Next shot everyone skates at normal speed (about 20 ft/s, before 8 to 11) and the puck is carried and passed. The shot still comes about 3 seconds later.
  - Continuous play off and nobody pressing: play went on to the next shot by itself. Part 78 took this out again.
  - Continuous play on: the clock runs faster, stops with play, and never goes back.
  - At 0:00 the period is over, even in the middle of a shot (that shot has no result): a whistle, everyone goes to the bench, and a card with a button to go on.
  - Watching a replay holds the clock and play until the button is pressed.
  - `tests/ui/gameFlow.test.ts` plays whole games and checks every frame: clock, score, order of shots, 3 seconds with the goalie before each shot, no jumps, nobody standing still.
- [x] Moving from the first moment after Next shot (part 76), asked for by the owner. No result changes.
  - The Next shot button cuts to everyone already skating into the zone, so they reach their places as the play opens. Before, they stood there for up to 2 seconds.
  - The shot still comes about 3 seconds after the button (`shotAfterS`), or a little later when the play itself takes longer.
  - The speed they come in with carries over into the play, which opens from a standstill. Fast forward with continuous play on ends the same way.
- [x] Continuous play off stops play (part 78), asked for by the owner. No shot result changes.
  - Off (the default for new players), in every mode: after a save, goal or miss the skaters glide to a stop within a second and stand still, as they did before part 69. The game clock stops too. Nothing moves until the player goes on to the next shot.
  - Your team's goals still to come are shown after the Next shot button.
  - On: the skaters play on, line up or celebrate, and a full game carries on into the next shot.
  - After the last whistle of a period or game everyone still goes to the bench.
- [x] The old start of a shot with continuous play off (part 79), asked for by the owner. No shot result changes.
  - Off: Next shot goes straight to the first moment of the next play, as before part 69. No lead-in, no 3-second wait and no fade from black. The goalie starts in the usual place.
  - Your team's goals are still scored on the ice first (part 75), and the next shot then starts the same way.
  - On: unchanged. The lead-in, the 3 seconds with the goalie and Fast forward (parts 72, 73, 76 and 77) belong to continuous play only.
- [x] A win is celebrated (part 80), asked for by the owner. No shot result changes.
  - At the end of a full game, after regulation, overtime or a shootout, the winners skate to their goalie with their arms up while the losers go to the bench. About 14 seconds later the winners follow. A goal of the winners still being celebrated is celebrated first.
  - When the player's team wins, its skaters come to the player's goalie, and the player keeps control until they leave. When the other team wins, it celebrates around its own goalie near center ice.
  - When the winner is the home team of the arena, the player's or not, there is a show of 20 seconds: the house lights go down, spotlights in the team's colors sweep the ice, confetti falls and lies on the ice, phones and cameras light up in the stands, the fans are on their feet, the scoreboard and ribbon say that the home team won, and the goal horn sounds (still 4 seconds at most).
  - When the visitors win, the arena stays as it is.
  - It is on every graphics quality, with less confetti on Low. With reduced motion set on the device, nothing sweeps, flashes, falls or jumps; the spotlights stand still.
- [x] A film look (part 81), asked for by the owner. No shot result changes. Medium and High only; Low stays as it was.
  - The ice is a real mirror on Medium too, not only on High: players, boards, lights and the net show in it, clearer than before.
  - The main light stands low and warm behind the play: long cool shadows, a bright streak on the ice, and glowing edges on helmets and shoulders.
  - Warm lit air and stronger light shafts, darker stands, cool shade against warm light, darker corners and a little film grain. With reduced motion set on the device there is no grain.
  - No blur during live play, so the puck stays sharp. All four arenas were matched to the new light.
  - Fixed on the way: when the player's team was the visitor and won in overtime, the home crowd cheered for it.
- [x] Realistic players (part 82), asked for by the owner. Medium and High only; Low stays as it was. The reserves on the benches keep the old figure.
  - Every skater has a real face, a helmet with a visor, a draped jersey, padded pants, socks, hockey gloves and laced skates.
  - Skating, player size and shot results are the same: it moves on the joints the old figure used. Gloves and stick press the jersey in, and each hand turns to hold the shaft.
  - Six faces, and twelve mixes of face, skin, hair, eyes and beard, so teammates look different.
  - Both goalies wear a draped jersey and padded pants and have a face behind the cage. Pads, glove, blocker, stick and mask keep their shapes, because shots play off them.
  - About 1 MB more to download, once. If it cannot be had, the old figures play on.
  - The faces are invented, not real people. The body comes from MakeHuman (CC0).
- [x] More shots in a full game, and P to pause (part 83), asked for by players. How a shot plays out does not change.
  - Every full period has at least 10 shots on goal, with continuous play on or off (5 since part 84). Before, a period had 4 to 8 shots, and the ones that missed the net were not counted, so about 1 period in 300 showed a single shot.
  - The dangerous chances are as many as before. The rest are easier shots from far out with a clear lane, always on the net (gone since part 84). A few more wait near the end of each period and only come if it is still short.
  - Your team still scores about as often, but never twice between the same two shots, so those goals no longer pile up while you wait.
  - P pauses and resumes like Esc, unless you gave P another job. The Settings button and the tutorial name both keys.
  - A full game saved before this change cannot be continued. The win-loss record stays.
- [x] Nobody stands still before a shot (part 84), asked for by the owner. Full game only; free play, drills and challenges do not change.
  - Attackers curl and cut and defenders go with them until the shot. Before, skaters went to a spot and waited there, standing for 11 to 22% of the time; now 2 to 6%.
  - The shot, its passes, who stands where at the release and so the difficulty of each shot are the same as without it.
  - Both teams skate into the first shot during the 3-2-1 count. Before, everyone was frozen for those 4 seconds.
  - After a fast forward, whoever is in place early circles instead of waiting.
  - The easier long shots of part 83 are gone. Every shot is an ordinary play, and a full period has at least 5 on goal.
  - A full game saved before this change cannot be continued. The win-loss record stays.
- [x] Plays that make hockey sense (part 85), asked for by the owner. Full game only; free play, drills and challenges do not change.
  - Whoever has the puck attacks with pace, and his teammates get open, keep their distance and stay onside.
  - Every defender has a man and stays between him and the net. The nearest one closes on whoever has the puck. On a rush they skate back hard and the middle is covered first.
  - Play flows into the next shot: no more slow seconds while the defense drifts off to its places. This holds with continuous play on or off and after a fast forward.
  - Who shoots, from where, when and how well stays what the play had decided.
  - The crowd wears the home team's color, about 1 fan in 10 the away team's, and a few neutral coats. All graphics levels.
  - SAVE, BLOCKED, GOAL and the other result words go away after 4 seconds, in every mode. In a full game the details go with them and the buttons stay.
- [~] Youth, junior, and pro presets, plus outdoor, ball, and roller hockey: a Level setting (main menu and Settings) makes shooters Youth, Junior or Pro, scaling shot speed, windup and aim on top of difficulty; Daily Shootout and the Daily challenge drill stay Pro. Outdoor, ball and roller hockey are not built (owner plays indoor ice only).
- [x] Spatial audio, crowd noise, teammate callouts: hits are panned, quieter with distance and muffled from behind; a synthesized home crowd murmurs, swells as a shot builds and cheers, groans or gasps at the result; teammates call "Screen!", "Pass!" and "Rebound!" with the browser's built-in speech (the voice depends on the computer). Volume, crowd and callouts are in Settings; callouts are captioned.
- [x] VR with tracked hands, experimental webcam body tracking: Enter VR (main menu, shown only when the browser supports WebXR `immersive-vr`) opens a browser-only stereo WebXR session in the crease at 1:1 physical scale, maps tracked left/right hands/controllers to glove and blocker aim, and maps controller thumbsticks/triggers/buttons to shuffle, butterfly, next shot and replay. Experimental webcam head tracking (camera look & lean, browser-only, zero-dependency) is in Settings.
- [x] Mobile layout, offline support: on an upright phone the result is a bottom sheet and the touch controls step aside for it, so the net and shooter stay in view; sideways, the result sits above Pause and the other touch controls step aside; menus and panels fit the screen. After one visit the game opens and plays with no connection.
- [x] Trackpad aim (Settings): a smaller area around the middle of the screen moves the glove its full range, with a reach slider (30-100%), for laptop trackpads. Off by default.
- [x] Motion-sickness options, colorblind modes, remappable controls, captions: field of view, steady camera, comfort vignette, three color modes, keyboard and gamepad remapping (Esc, Tab and Start are fixed; P also pauses unless it is remapped), and captions for sound events. Touch controls are not remappable.
- [ ] Moderation, privacy and parental controls
- [ ] Free tier with paid coach and team features
- [x] Visitor counts: Vercel Web Analytics, on the Vercel site only
- [ ] Bug reporting, admin panel
