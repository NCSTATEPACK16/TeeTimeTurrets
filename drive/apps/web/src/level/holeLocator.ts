import type { HolesJson, PointXZ } from '@gcs/level-schema';
import { uiConfig } from '../ui/uiConfig';

export type HoleInfo = HolesJson['holes'][number];

/** Distance from (x, z) to the segment a→b, in meters. */
export function distanceToSegment(x: number, z: number, a: PointXZ, b: PointXZ): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
  return Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
}

/**
 * Which hole the cart is on: the hole whose tee-to-green line is nearest, or none when every hole
 * is farther than `uiConfig.holeLocator.maxDistanceM` (the clubhouse lawn, the woods between holes).
 *
 * A doglegged hole is still read as its straight tee-to-green line. That is close enough for a
 * label, and the holes.json packet carries nothing finer.
 *
 * The current hole is kept until another is nearer by `switchMarginM`, so the number does not
 * flicker where two holes run side by side.
 */
export class HoleLocator {
  private current: HoleInfo | null = null;

  constructor(private readonly holes: readonly HoleInfo[]) {}

  locate(x: number, z: number): HoleInfo | null {
    const { maxDistanceM, switchMarginM } = uiConfig.holeLocator;
    let best: HoleInfo | null = null;
    let bestD = Infinity;
    for (const hole of this.holes) {
      const d = distanceToSegment(x, z, hole.tee, hole.green);
      if (d < bestD) {
        bestD = d;
        best = hole;
      }
    }
    if (best === null || bestD > maxDistanceM) {
      this.current = null;
      return null;
    }
    const held = this.current;
    if (held !== null && held !== best) {
      const heldD = distanceToSegment(x, z, held.tee, held.green);
      if (heldD <= maxDistanceM && heldD - bestD < switchMarginM) return held;
    }
    this.current = best;
    return best;
  }
}
