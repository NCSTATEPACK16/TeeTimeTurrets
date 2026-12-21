import type { Vec2 } from "./course";

/**
 * The corridor centreline: a centripetal Catmull-Rom curve through the hole's control points,
 * flattened once at construction into an arc-length-parameterised polyline.
 *
 * Centripetal parameterisation (alpha = 0.5) rather than uniform: uniform Catmull-Rom produces
 * cusps and self-intersection when control points are unevenly spaced, and a cusp in the
 * corridor centreline is a fold in the terrain. A dog-leg apex sitting close to the tee is
 * exactly the uneven spacing that triggers it.
 *
 * `t` is normalised arc length rather than a knot parameter, and both `pointAt` and `nearest`
 * read the same polyline. That makes them exact inverses -- pointAt(nearest(p).t) is the very
 * point nearest measured to -- which is what terrain.ts's carving needs for lateral camber to
 * be zero by construction rather than merely small.
 */

export interface MutableVec2 {
  x: number;
  z: number;
}

export interface NearestPoint {
  distance: number;
  t: number;
}

/** Scratch factory, so callers in the hot loop have something to reuse. */
export function createNearestPoint(): NearestPoint {
  return { distance: 0, t: 0 };
}

export interface Spline {
  pointAt(t: number): Vec2;
  pointInto(t: number, out: MutableVec2): void;
  nearest(x: number, z: number): NearestPoint;
  nearestInto(x: number, z: number, out: NearestPoint): void;
  tangentInto(t: number, out: MutableVec2): void;
  readonly length: number;
}

/**
 * Target polyline spacing. The spec sizes `nearest` at a ~200-segment scan for a ~200 m hole,
 * which is this. The per-segment floor keeps short test curves resolved finely enough that a
 * cusp is visible rather than sampled over.
 */
const SAMPLE_SPACING_M = 1.0;
const MIN_SAMPLES_PER_SEGMENT = 16;

/** Guards the knot spacing so duplicated control points cannot divide by zero. */
const MIN_KNOT_DELTA = 1e-6;

/** Segments to a chunk in nearestInto's pruning: 16 m of a hole's centreline at 1 m spacing. */
const CHUNK_SEGMENTS = 16;

/**
 * How far past the distance found a chunk's box may lie and still be scanned: relative, plus an
 * absolute floor for points on the curve. Rounding in a squared distance on a course a few km
 * across is around 1e-12 of it, so this only ever scans more, never less.
 */
const PRUNE_MARGIN = 1e-9;

/**
 * `chunkSegments` is nearestInto's pruning grain. Leave it be: a test passes one chunk for the whole
 * polyline, which is the scan of every segment, to check the pruned scan against.
 */
export function createSpline(control: readonly Vec2[], alpha = 0.5, chunkSegments = CHUNK_SEGMENTS): Spline {
  if (control.length < 2) throw new Error("createSpline needs at least two control points");

  // Duplicate the endpoints so the first and last segments have the neighbours Catmull-Rom
  // needs. Reflecting instead would let the curve overshoot past the tee and the cup.
  const p: Vec2[] = [control[0], ...control, control[control.length - 1]];

  const knots = new Float64Array(p.length);
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    knots[i] = knots[i - 1] + Math.max(MIN_KNOT_DELTA, Math.pow(d, alpha));
  }

  /**
   * Barry-Goldman pyramidal evaluation of the segment between p[i] and p[i+1], for a knot
   * value `u` in [knots[i], knots[i+1]]. Written out rather than reduced to the uniform
   * Catmull-Rom basis matrix, because the basis matrix is only valid for evenly spaced knots
   * and using it here is the standard way to accidentally ship uniform parameterisation.
   */
  function evaluate(i: number, u: number, out: MutableVec2): void {
    const t0 = knots[i - 1];
    const t1 = knots[i];
    const t2 = knots[i + 1];
    const t3 = knots[i + 2];

    const a1x = ((t1 - u) * p[i - 1].x + (u - t0) * p[i].x) / (t1 - t0);
    const a1z = ((t1 - u) * p[i - 1].z + (u - t0) * p[i].z) / (t1 - t0);
    const a2x = ((t2 - u) * p[i].x + (u - t1) * p[i + 1].x) / (t2 - t1);
    const a2z = ((t2 - u) * p[i].z + (u - t1) * p[i + 1].z) / (t2 - t1);
    const a3x = ((t3 - u) * p[i + 1].x + (u - t2) * p[i + 2].x) / (t3 - t2);
    const a3z = ((t3 - u) * p[i + 1].z + (u - t2) * p[i + 2].z) / (t3 - t2);

    const b1x = ((t2 - u) * a1x + (u - t0) * a2x) / (t2 - t0);
    const b1z = ((t2 - u) * a1z + (u - t0) * a2z) / (t2 - t0);
    const b2x = ((t3 - u) * a2x + (u - t1) * a3x) / (t3 - t1);
    const b2z = ((t3 - u) * a2z + (u - t1) * a3z) / (t3 - t1);

    out.x = ((t2 - u) * b1x + (u - t1) * b2x) / (t2 - t1);
    out.z = ((t2 - u) * b1z + (u - t1) * b2z) / (t2 - t1);
  }

  // Flatten every interior segment into one polyline.
  const xs: number[] = [];
  const zs: number[] = [];
  const scratch: MutableVec2 = { x: 0, z: 0 };
  for (let i = 1; i < p.length - 2; i++) {
    const chord = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].z - p[i].z);
    const steps = Math.max(MIN_SAMPLES_PER_SEGMENT, Math.ceil(chord / SAMPLE_SPACING_M));
    for (let s = 0; s < steps; s++) {
      evaluate(i, knots[i] + ((knots[i + 1] - knots[i]) * s) / steps, scratch);
      xs.push(scratch.x);
      zs.push(scratch.z);
    }
  }
  evaluate(p.length - 3, knots[p.length - 2], scratch);
  xs.push(scratch.x);
  zs.push(scratch.z);

  // Cumulative arc length, so t is distance travelled rather than a knot value.
  const cumulative = new Float64Array(xs.length);
  for (let i = 1; i < xs.length; i++) {
    cumulative[i] = cumulative[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  const total = cumulative[cumulative.length - 1];

  function pointInto(t: number, out: MutableVec2): void {
    const target = Math.min(1, Math.max(0, t)) * total;
    // Binary search for the segment containing `target`.
    let lo = 0;
    let hi = cumulative.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] <= target) lo = mid;
      else hi = mid;
    }
    const span = cumulative[hi] - cumulative[lo];
    const f = span < MIN_KNOT_DELTA ? 0 : (target - cumulative[lo]) / span;
    out.x = xs[lo] + (xs[hi] - xs[lo]) * f;
    out.z = zs[lo] + (zs[hi] - zs[lo]) * f;
  }

  function pointAt(t: number): Vec2 {
    const out: MutableVec2 = { x: 0, z: 0 };
    pointInto(t, out);
    return out;
  }

  // The polyline in chunks of `chunkSegments` segments, each with the box round its points, for
  // nearestInto's pruning. A segment's nearest point lies in its chunk's box, so a chunk whose box is
  // farther away than a distance already found cannot hold the nearest point.
  const segmentCount = xs.length - 1;
  const chunkCount = Math.ceil(segmentCount / chunkSegments);
  const boxMinX = new Float64Array(chunkCount);
  const boxMaxX = new Float64Array(chunkCount);
  const boxMinZ = new Float64Array(chunkCount);
  const boxMaxZ = new Float64Array(chunkCount);
  /** Each chunk's squared distance from the point nearestInto is asked about. Scratch, reused. */
  const chunkBoundSq = new Float64Array(chunkCount);
  for (let c = 0; c < chunkCount; c++) {
    const last = Math.min(segmentCount, (c + 1) * chunkSegments);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    // Segments first..last-1 run through points first..last.
    for (let i = c * chunkSegments; i <= last; i++) {
      minX = Math.min(minX, xs[i]);
      maxX = Math.max(maxX, xs[i]);
      minZ = Math.min(minZ, zs[i]);
      maxZ = Math.max(maxZ, zs[i]);
    }
    boxMinX[c] = minX;
    boxMaxX[c] = maxX;
    boxMinZ[c] = minZ;
    boxMaxZ[c] = maxZ;
  }

  // nearestInto's running nearest, kept out here so that a query allocates nothing.
  let runSq = Infinity;
  let runArc = 0;

  /**
   * Chunk c's segments, in order, against the running nearest: a strictly nearer segment replaces
   * it, so the first of any tie stays. The arithmetic of the full scan this replaced, unchanged.
   */
  function scanChunk(c: number, x: number, z: number): void {
    // Locals in the loop: a closure variable read every segment is measurably slower.
    let bestSq = runSq;
    let bestArc = runArc;
    const last = Math.min(segmentCount, (c + 1) * chunkSegments);
    for (let i = c * chunkSegments; i < last; i++) {
      const ax = xs[i];
      const az = zs[i];
      const bx = xs[i + 1] - ax;
      const bz = zs[i + 1] - az;
      const lengthSq = bx * bx + bz * bz;
      const f =
        lengthSq < MIN_KNOT_DELTA
          ? 0
          : Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / lengthSq));
      const dx = x - (ax + bx * f);
      const dz = z - (az + bz * f);
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq < bestSq) {
        bestSq = distanceSq;
        bestArc = cumulative[i] + f * Math.sqrt(lengthSq);
      }
    }
    runSq = bestSq;
    runArc = bestArc;
  }

  /**
   * The nearest point on the polyline: a scan of every segment, in order, keeping the first
   * nearest, with the chunks that cannot hold it skipped. The terrain asks this of every hole near
   * every vertex it builds, so at load it ran millions of times: the brute-force scan was 8 of the
   * 17 s a match took to start in headless Chromium (December 2026).
   *
   * Skipping changes no result, to the bit. The chunk whose box is nearest is scanned first, and
   * gives a distance the nearest point is no farther than. Then every chunk whose box is within that
   * (plus a margin far wider than rounding) is scanned in order, with the full scan's arithmetic.
   * Every segment that ties for nearest is in one of them, so the first of them wins, as before. The
   * first chunk's own nearest joins the run in its place in the order rather than being scanned
   * twice. `spline.test.ts` checks all of it against the full scan.
   */
  function nearestInto(x: number, z: number, out: NearestPoint): void {
    let guess = 0;
    let guessBoundSq = Infinity;
    for (let c = 0; c < chunkCount; c++) {
      const ex = Math.max(boxMinX[c] - x, 0, x - boxMaxX[c]);
      const ez = Math.max(boxMinZ[c] - z, 0, z - boxMaxZ[c]);
      const boundSq = ex * ex + ez * ez;
      chunkBoundSq[c] = boundSq;
      if (boundSq < guessBoundSq) {
        guessBoundSq = boundSq;
        guess = c;
      }
    }
    runSq = Infinity;
    runArc = 0;
    scanChunk(guess, x, z);
    const guessSq = runSq;
    const guessArc = runArc;
    const reachSq = guessSq * (1 + PRUNE_MARGIN) + PRUNE_MARGIN;

    runSq = Infinity;
    runArc = 0;
    for (let c = 0; c < chunkCount; c++) {
      if (c === guess) {
        // Scanned from nothing, its first nearest: met here in order, it replaces only a farther one.
        if (guessSq < runSq) {
          runSq = guessSq;
          runArc = guessArc;
        }
      } else if (chunkBoundSq[c] <= reachSq) {
        scanChunk(c, x, z);
      }
    }
    out.distance = Math.sqrt(runSq);
    out.t = total < MIN_KNOT_DELTA ? 0 : runArc / total;
  }

  function nearest(x: number, z: number): NearestPoint {
    const out = createNearestPoint();
    nearestInto(x, z, out);
    return out;
  }

  /** Forward difference on the polyline, one sample either side, normalised. */
  function tangentInto(t: number, out: MutableVec2): void {
    const step = total < MIN_KNOT_DELTA ? 0 : SAMPLE_SPACING_M / total;
    const a: MutableVec2 = { x: 0, z: 0 };
    const b: MutableVec2 = { x: 0, z: 0 };
    pointInto(Math.max(0, t - step), a);
    pointInto(Math.min(1, t + step), b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const magnitude = Math.hypot(dx, dz);
    if (magnitude < MIN_KNOT_DELTA) {
      out.x = 1;
      out.z = 0;
      return;
    }
    out.x = dx / magnitude;
    out.z = dz / magnitude;
  }

  return { pointAt, pointInto, nearest, nearestInto, tangentInto, length: total };
}
