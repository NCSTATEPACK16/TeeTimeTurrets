/**
 * Smoke check for free drive's clubhouse (level/clubhouseSite.ts): it stands on the clubhouse lawn
 * of Tee Time Links, clear of the spawn, tee 1 and the cart paths, and the cart cannot drive into it.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { KIT_FOOTPRINTS } from '../../../../../src/sim/clubhouse';
import { Simulation } from '../../src/core/sim';
import { clubhouseSite } from '../../src/level/clubhouseSite';
import { NO_INPUT } from '../../src/vehicle/VehicleModel';
import { loadTestLevel } from '../helpers/packet';

const site = clubhouseSite('tee-time-links')!;
let sim: Simulation;

beforeAll(async () => {
  sim = await Simulation.create(await loadTestLevel('tee-time-links'), 'joyride');
});

/** WGS84 to UTM (zone 17N, the packet's EPSG:32617), the standard series to 6th order. */
function utm(lat: number, lon: number): [number, number] {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2;
  const c = ep2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (((lon + 81) * Math.PI) / 180);
  const m =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const e = k0 * n * (A + ((1 - t + c) * A ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * A ** 5) / 120) + 500000;
  const north =
    k0 *
    (m + n * Math.tan(phi) * ((A * A) / 2 + ((5 - t + 9 * c + 4 * c * c) * A ** 4) / 24 + ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * A ** 6) / 720));
  return [e, north];
}

/** The `clubhouse-rough` lawn in level coordinates: the packet's crs origin is the grid's north-west corner. */
function lawn(): [number, number][] {
  const geo = JSON.parse(readFileSync(new URL('../../../../pipeline/courses/tee-time-links/overrides.geojson', import.meta.url), 'utf8'));
  const feature = geo.features.find((f: { properties: { id?: string } }) => f.properties.id === 'clubhouse-rough');
  const { crs, grid } = sim.level.course;
  if (!crs) throw new Error('tee-time-links has no crs');
  return feature.geometry.coordinates[0].map(([lon, lat]: [number, number]) => {
    const [e, n] = utm(lat, lon);
    return [e - crs.originEasting - ((grid.width - 1) / 2) * grid.cellSize, crs.originNorthing - n - ((grid.height - 1) / 2) * grid.cellSize];
  });
}

function inside(poly: [number, number][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Distance from a point to the clubhouse's footprint rectangle (yaw 0 at this site). */
function clearance(x: number, z: number): number {
  const fp = KIT_FOOTPRINTS.clubhouse;
  const dx = Math.max(site.x + fp.minX - x, 0, x - (site.x + fp.maxX));
  const dz = Math.max(site.z + fp.minZ - z, 0, z - (site.z + fp.maxZ));
  return Math.hypot(dx, dz);
}

describe('free drive clubhouse (tee-time-links)', () => {
  it('stands on the clubhouse lawn, clear of the spawn, tee 1 and every cart path', () => {
    expect(site.yaw).toBe(0);
    const poly = lawn();
    const fp = KIT_FOOTPRINTS.clubhouse;
    for (const [x, z] of [
      [fp.minX, fp.minZ],
      [fp.maxX, fp.minZ],
      [fp.maxX, fp.maxZ],
      [fp.minX, fp.maxZ],
    ] as const) {
      expect(inside(poly, site.x + x, site.z + z), `corner ${x},${z}`).toBe(true);
    }
    const { spawn } = sim.level.course;
    expect(clearance(spawn.x, spawn.z)).toBeGreaterThanOrEqual(10);
    const tee1 = sim.level.holes.holes[0]!.tee;
    expect(clearance(tee1.x, tee1.z)).toBeGreaterThanOrEqual(10);
    for (const path of sim.level.paths.paths) {
      for (const [x, , z] of path.points) expect(clearance(x, z), path.id).toBeGreaterThanOrEqual(10);
    }
  });

  it('stops a full-throttle cart at the porch', () => {
    // From 25 m south, heading north at the porch left of the steps (the ramp is to the right).
    const front = site.z + 7;
    sim.launch({ x: site.x - 6, z: front + 25, headingDeg: 0 }, 6);
    let nearest = Infinity;
    sim.run({ ...NO_INPUT, throttle: 1 }, 6 * 60, (s) => {
      nearest = Math.min(nearest, s.cart.position().z);
    });
    expect(nearest).toBeGreaterThan(front);
    expect(nearest).toBeLessThan(front + 3);
  });
});
