/** Bump when a change to FULL_GAME (src/sim/config.ts) or src/fullgame/plan.ts would change the plan of an existing seed: old saves are dropped.
 * Its own file so the save module (in the entry chunk) does not pull the planner in. */
export const PLAN_VERSION = 5;
