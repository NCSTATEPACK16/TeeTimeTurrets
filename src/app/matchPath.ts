import { initPhysics } from "../sim/physicsInit";

/**
 * Everything a match needs that the title screen does not: the sim and Rapier, the course world,
 * and the match and results screens. `main.ts` reaches it through one dynamic import, so the
 * first chunk the browser loads holds the title, the clubhouse and three, and Rapier's WASM --
 * most of the download -- arrives while the player is still reading the menu.
 *
 * The title prefetches it (`main.ts`), and `warmPhysics` starts Rapier's WASM compiling then too,
 * so PLAY rarely waits on either.
 */
export { Sim } from "../sim/world";
export { buildCourseWorld } from "../sim/courseWorld";
export { rasterizeCartPaths, withCartPaths } from "../sim/cartPaths";
export { arenaFromCourse, captureSites, courseArenaZone, coursePickupSites } from "../sim/arena";
export { AUTHORED_CLUBHOUSE } from "../sim/authoredLayout";
export { MatchScreen } from "../ui/screens/MatchScreen";
export { MatchResultsScreen } from "../ui/screens/MatchResultsScreen";
export { courseMapHoles } from "../ui/courseMapHoles";

/** Starts Rapier's WASM compiling. `Sim.create` awaits the same promise (`sim/physicsInit.ts`), so
 *  calling this early only moves the cost. That sharing is load-bearing: two overlapping
 *  `RAPIER.init()` calls corrupt the world (see `initPhysics`). */
export function warmPhysics(): Promise<void> {
  return initPhysics();
}
