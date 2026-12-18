# Features

Checklist of every planned feature, grouped by milestone. Milestone 1 is built. Milestone 2 is built (approved by the owner on 2026-12-17). Milestone 3 is built (approved 2026-12-17); later milestones are not started.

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

## Milestone 4: Daily Shootout

- [ ] One real NHL shootout per day, identical for everyone, with a reset countdown
- [ ] Real shooter order, handedness, shot types, and results
- [ ] Three rounds, then sudden death
- [ ] One attempt per shot, with practice unlocked afterward
- [ ] User's results compared with the real goalie's
- [ ] Spoiler-free emoji share card
- [ ] Shooter scouting cards, guess-the-game bonus, streaks, percentile rank, friend leaderboards
- [ ] Archive, themed days, crowd-based difficulty rating
- [ ] Server-side score checking by re-running the input log
- [ ] Separate leaderboards for mouse, touch, controller, and VR
- [ ] Admin tool to review and fix scenarios before publishing, with several weeks queued and offseason coverage
- [ ] Data notes: the unofficial endpoint is https://api-web.nhle.com/v1/gamecenter/{gameId}/play-by-play. Fetch and inspect a real response before designing around it. Store processed copies and never call it from the browser. Check whether shootout goals have tracking data. Do not assume they do.

## Milestone 5: Real Game Scenarios

- [ ] Segments of 15-60 seconds with real score, period, clock, and strength
- [ ] Objectives: survive, allow no more than one goal, or beat the real result
- [ ] Pre-scenario briefing and scorebug
- [ ] Full sequences with zone entries, passes, screens, rebounds, and line changes
- [ ] Filters by team, season, goalie, situation, and difficulty
- [ ] Collections: overtime winners, Game 7s, penalty kills, famous saves
- [ ] "Last night in the NHL" generated from new games
- [ ] Goalie Gauntlet: every shot one goalie faced in a game
- [ ] Replay mode: the play stays fixed and each shot is judged separately
- [ ] Live mode: AI takes over after the first different outcome
- [ ] Accuracy label on every scenario: Tracked, Reconstructed, or Simulated
- [ ] Mix goals with saves and misses, so users cannot assume every shot scores
- [ ] Scoring weighted by shot difficulty
- [ ] Side-by-side comparison with the real play and a link to the official highlight
- [ ] Automatic ranking of games by drama
- [ ] Data notes: tracking appears to be available for goals only. Reconstruct motion for other events from play-by-play data and label it honestly.

## Milestone 6: Platform and Expansion

- [ ] Accounts, cloud saves, full-game mode
- [ ] Head-to-head on identical shots, shooter vs. goalie multiplayer
- [ ] Coach accounts, assigned drills, timestamped notes, team dashboards
- [ ] Clip export, embeddable scenarios
- [ ] Pads, mask, and jersey designer with original designs
- [ ] Mask cage overlay, peripheral vision, focus blur, separate head tracking
- [ ] Rink, lighting, crowd, and ice wear options
- [ ] Youth, junior, and pro presets, plus outdoor, ball, and roller hockey
- [ ] Spatial audio, crowd noise, teammate callouts
- [ ] VR with tracked hands, experimental webcam body tracking
- [ ] Mobile layout, offline support
- [ ] Motion-sickness options, colorblind modes, remappable controls, captions
- [ ] Moderation, privacy and parental controls
- [ ] Free tier with paid coach and team features
- [ ] Analytics, bug reporting, admin panel
