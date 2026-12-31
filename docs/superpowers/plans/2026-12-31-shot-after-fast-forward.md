# Prompt: 3 seconds with the goalie after a fast forward

Goalie Sim, full game. Give the player 3 seconds with the goalie before the next shot after a fast forward.

## Problem

- Fast forward runs play 8 times faster until the next shot's opening places, then hands over. The shot is released 1.15 to 4.2 seconds later (1.9 typical; 4 in 5 come in under 3).
- At the hand-over the goalie is moved back to the middle of the net, so ground the player has just taken is lost.
- On a phone the goalie's controls are hidden while the last result is on screen.

## Build

1. Fast forward (the button, N, a gamepad, touch) returns to normal speed early enough that the next shot is released no sooner than 3.0 s of play later. Play carries on through those seconds: nobody freezes, and there is no countdown.
2. Pressing again (Skip), and one press with reduced motion, goes straight to that same moment, never past it. Pressing after that does nothing until the shot.
3. If the button is pressed when less than 3 s is left, the shot waits until the 3 s are up.
4. In those seconds the result panel is gone, so phones show the goalie's controls. Watching a replay then brings the panel back.
5. As a fast forward begins the goalie glides back to the usual place in front of the net. From there on the ground the player takes in those 3 seconds is kept: the next shot starts with the goalie where they are. Its replay starts there too and gives the same result.

## Do not change

- The shot itself: who shoots, when, from where and how fast. A shot that starts with the goalie in the usual place gives the same result as before.
- A break that is left alone stays exactly as it is. Period ends and shootouts keep their 7-second break (a shootout attempt already takes over 3 s).
- Saved games, challenge links and the Daily Shootout.

## Rules

- The 3 s is a tuning value in `src/sim/config.ts`. `src/sim` stays deterministic and free of React, Three.js and browser APIs.
- Work on a new branch. Do not merge or push. Never loosen a test.

## Done when

- A test measures the fast-forwarded breaks of a game, with one press and with two: release is at least 3.0 s after normal speed returns.
- A test shows the goalie's place carries over and the replay matches the live result.
- The unit tests, browser tests, lint, types and build pass, and the old and new results of about 800 shots are identical.
- It has been watched in a browser on a computer-size and a phone-size screen.
