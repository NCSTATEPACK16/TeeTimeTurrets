import RAPIER from "@dimforge/rapier3d-compat";

/**
 * Rapier's WASM, loaded once. Every caller in the game goes through here, never `RAPIER.init()`.
 *
 * `RAPIER.init()` is not safe to call twice at once. Its wasm-bindgen loader only checks whether
 * an instance already *exists*, not whether one is on its way, so two calls that overlap each
 * compile and instantiate the module. The second to finish replaces the first, and a world built
 * between the two runs on memory that is no longer the module's: its first `world.step()` traps
 * with "memory access out of bounds", and every Rapier call after that does too.
 *
 * The game overlapped them whenever a player teed off before the title screen's prefetch
 * (`app/matchPath.ts` `warmPhysics`) had finished compiling, since `Sim.create` called
 * `RAPIER.init()` again. On a fast machine the prefetch wins by seconds; on a slow one (software
 * GL in a cloud container, or a phone) it did not, which is the "headless match crashes" of
 * November 2026. Sharing the promise makes the second call wait for the first instead.
 */
let ready: Promise<void> | null = null;

export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init().then(() => undefined);
  return ready;
}
