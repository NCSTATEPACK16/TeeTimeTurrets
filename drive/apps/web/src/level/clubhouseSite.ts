/**
 * Where a level's clubhouse stands: Turrets' clubhouse (`src/entities/graphs/clubhouse.json`, the
 * `clubhouse` piece), placed by its graph origin, the plinth's centre at ground contact. The front
 * door faces graph +Z; `yaw` turns it about +Y as three and Rapier both read it. The base stands at
 * the terrain height under (x, z), and the plinth reaches 1 m below that, as in the arena.
 *
 * Read by the physics (`physics/clubhouseColliders.ts`), the view (`env/clubhouse.ts`) and the map.
 * A level with no entry has no clubhouse.
 */
export interface ClubhouseSite {
  x: number;
  z: number;
  yaw: number;
}

export const CLUBHOUSE_SITES: Readonly<Record<string, ClubhouseSite>> = {
  /*
   * The north half of the `clubhouse-rough` lawn (pipeline/courses/tee-time-links/overrides.geojson,
   * about x -452..-350, z -235..-165 in level coordinates), front to the south: towards tee 1 and the
   * start of the hole 1 cart path, 40 m and 33 m away. The site is rough and falls 0.5 m across
   * the footprint, which the sunk plinth covers. test/env/clubhouse.test.ts holds it to the lawn.
   */
  'tee-time-links': { x: -405, z: -212, yaw: 0 },
};

export function clubhouseSite(levelId: string): ClubhouseSite | null {
  return CLUBHOUSE_SITES[levelId] ?? null;
}
