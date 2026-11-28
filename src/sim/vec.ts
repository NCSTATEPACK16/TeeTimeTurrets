/**
 * The sim's two plain vector shapes, declared once. `src/physics/**` and the rest of `src/sim/**`
 * import them from here; `course.ts` re-exports both for the importers that already used it.
 *
 * Shapes only. The sim does its vector arithmetic inline (`Math.hypot`, a hand-written dot
 * product), mostly on hot paths where a helper call per sample is not wanted, so there are no
 * helpers to share.
 */

/** A point or offset on the ground plane. Immutable: this is spec data. */
export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/**
 * Mutable on purpose: this is the shape the sim passes around as reusable scratch, per the
 * no-allocation-in-the-hot-loop rule.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
