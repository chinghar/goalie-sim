# Features

Checklist of every planned feature, grouped by milestone. Milestone 1 is built. Milestone 2 is built (approved by the owner on 2026-12-17). Milestone 3 is built (approved 2026-12-17). Milestone 4 is built (approved 2026-12-17), client-only; Milestone 5 is built (approved 2026-12-17). Milestone 6 part 1, the Broadcast look, is built (approved 2026-12-18); the rest of Milestone 6 is not started.

## Milestone 1: Core Simulator (built)

- [x] First-person camera at eye height, with goalie height adjustable from 5'6" to 6'8"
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
- [x] Playable with no signup, with a control tutorial under 60 seconds
- [x] Low, medium, and high graphics settings
- [x] Input-lag calibration, with the offset applied to displayed reaction times
- [x] Visual style: clean, cold arena lighting, high puck-to-ice contrast, minimal HUD that never covers the shooter or net
- [x] Added at owner request: hold F to look down, so pads and stick are visible in first person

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

## Milestone 5: Real Game Scenarios (built, client-only)

Owner's decisions (2026-12-17): client-only, like Milestone 4: no backend, database or login. A local script fetches and processes games, the processed JSON is committed, and the browser never calls the NHL endpoint. A curated set, not every game. Chain single-shot sim runs, with no Simulation Spec change.

Decisions (builder's calls where the spec left them open):
- Curated set (cut to 120 games by the owner's decision): the top 32 regular-season games from 2023-24 by drama and all 88 games of the 2024 playoffs. It holds 4 Game 7s, 45 overtime games, 6,681 segments and 10,547 faced shots (7.0% goals, 58.9% saves, 34.1% misses). The data is 4.6 MB on disk, within the 3-5 MB that was planned.
- A segment is a chain of single-shot sim runs. Score, clock and strength carry between shots above the sim. The goalie resets between shots.
- The default objective is always "Survive", so the default never hints at the real outcome. "Beat the real result" is shown without the real goal count.
- Retries are unlimited. The first and best runs are kept. A run that is abandoned before the last shot is discarded.
- Live mode compares outcomes as goal against no goal. After the first difference, generated shots follow at gaps drawn from the goalie's real shot gap in that game, within a window that runs to at least 60 s after the segment start (capped at the period end), and a goal ends the segment.
- Blocked-shot events in the NHL feed belong to the shooting team. The series game number comes from the schedule endpoint. Segments never overlap, so one may be shorter than 15 s at a period end.
- `realXg` is this simulator's estimate of shot difficulty. It is not real-world data.
- Plain backhands do not deke. Only wrap-arounds, between-the-legs and cradle shots do.
- Runs are kept in memory when browser storage is blocked. Input logs are stored for the best run only, and a full quota drops the oldest records.

- [x] Segments of 15-60 seconds with real score, period, clock, and strength (a segment can be shorter at a period end)
- [x] Objectives: survive, allow no more than one goal, or beat the real result
- [x] Pre-scenario briefing and scorebug
- [~] Full sequences with zone entries, passes, screens, rebounds, and line changes: the real shots, blocked shots and cut-ins are real. Approaches, screens and tips are generated from the shot's context (rebound, rush, faceoff, cycle). Passes and line changes are not in the data and are not shown.
- [x] Filters by team, season, goalie, situation, and difficulty (the data covers one regular season and one playoff year)
- [x] Collections: overtime winners, Game 7s, penalty kills, famous saves (the highest `realXg` saves in the data)
- [~] "Last night in the NHL": the latest-games list is titled that way only when the newest fetched date is yesterday (UTC). It is as fresh as the last `fetch --date` and deploy.
- [x] Goalie Gauntlet: every shot one goalie faced in a game, with a running save percentage in the scorebug
- [x] Replay mode: the play stays fixed and each shot is judged separately
- [x] Live mode: AI takes over after the first different outcome
- [~] Accuracy label on every scenario: Reconstructed and Simulated are used. Tracked exists as a label, but nothing uses it, because the tracking endpoint (`wsr.nhle.com`) returns 403.
- [x] Mix goals with saves and misses, so users cannot assume every shot scores
- [x] Scoring weighted by shot difficulty
- [x] Side-by-side comparison with the real play: goals link to nhl.com; saves and misses have no clip, and the result screen says so
- [x] Automatic ranking of games by drama
- [x] Data notes: tracking is not available (403), so every scenario is reconstructed from play-by-play and labeled so. Local script: `scripts/games.mjs` (fetch by season, playoffs or date, review, reprocess with `data/game-overrides.json`).

## Milestone 6: Platform and Expansion

- [~] Accounts, cloud saves, full-game mode: Full game (main menu) plays a made-up game of about 14-22 shots (16-20 before the opponent's strength is counted) over three periods, with an opponent power play, your team scoring between your shots, intermission cards, a shootout on a tie and a win or loss; it is saved after every shot (Continue game) and keeps a win-loss record in this browser. Accounts and cloud saves are not built (they need a server).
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
- [~] Youth, junior, and pro presets, plus outdoor, ball, and roller hockey: a Level setting (main menu and Settings) makes shooters Youth, Junior or Pro, scaling shot speed, windup and aim on top of difficulty; Daily Shootout, real games and the Daily challenge drill stay Pro. Outdoor, ball and roller hockey are not built (owner plays indoor ice only).
- [x] Spatial audio, crowd noise, teammate callouts: hits are panned, quieter with distance and muffled from behind; a synthesized home crowd murmurs, swells as a shot builds and cheers, groans or gasps at the result; teammates call "Screen!", "Pass!" and "Rebound!" with the browser's built-in speech (the voice depends on the computer). Volume, crowd and callouts are in Settings; callouts are captioned.
- [x] VR with tracked hands, experimental webcam body tracking: Enter VR (main menu, shown only when the browser supports WebXR `immersive-vr`) opens a browser-only stereo WebXR session in the crease at 1:1 physical scale, maps tracked left/right hands/controllers to glove and blocker aim, and maps controller thumbsticks/triggers/buttons to shuffle, butterfly, next shot and replay. Experimental webcam head tracking (camera look & lean, browser-only, zero-dependency) is in Settings.
- [x] Mobile layout, offline support: on an upright phone the result is a bottom sheet and the touch controls step aside for it, so the net and shooter stay in view; sideways, the result sits above Pause and the other touch controls step aside; menus and panels fit the screen. After one visit the game opens and plays with no connection.
- [x] Trackpad aim (Settings): a smaller area around the middle of the screen moves the glove its full range, with a reach slider (30-100%), for laptop trackpads. Off by default.
- [x] Motion-sickness options, colorblind modes, remappable controls, captions: field of view, steady camera, comfort vignette, three color modes, keyboard and gamepad remapping (Esc, Tab and Start are fixed), and captions for sound events. Touch controls are not remappable.
- [ ] Moderation, privacy and parental controls
- [ ] Free tier with paid coach and team features
- [ ] Analytics, bug reporting, admin panel
