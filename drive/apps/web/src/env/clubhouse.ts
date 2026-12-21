import { Group } from 'three/webgpu';
// Shared data: the arena's clubhouse set (art/clubhouse_v2_kit.py), of which free drive draws the clubhouse.
import clubhouseSet from '../../../../../src/entities/graphs/clubhouse.json';
import type { HeightSampler } from '../level/heightSampler';
import type { ClubhouseSite } from '../level/clubhouseSite';
import { buildGraph, drawBySlot, type PrimitiveGraph } from '../vehicle/cartGraph';

/** The `clubhouse` piece of the set as a graph of its own, with the set's slots. */
export function clubhouseGraph(): PrimitiveGraph {
  const set = clubhouseSet as unknown as Omit<PrimitiveGraph, 'root'> & { props: Record<string, PrimitiveGraph['root']> };
  return { name: 'clubhouse', version: set.version, units: set.units, slots: set.slots, root: set.props['clubhouse']! };
}

/**
 * Turrets' clubhouse at the level's site, on the same graph and slot merge as the cart: one draw
 * per colour slot, ten for the building. Static, so it is merged once and never posed. Its
 * colliders are physics/clubhouseColliders.ts, from the same site and base height.
 */
export function createClubhouse(site: ClubhouseSite, heights: HeightSampler): { group: Group; dispose(): void } {
  const built = buildGraph(clubhouseGraph());
  const draw = drawBySlot(built, []);
  const group = new Group();
  group.name = 'clubhouse';
  group.position.set(site.x, heights.heightAt(site.x, site.z), site.z);
  group.rotation.y = site.yaw;
  group.add(built.root);
  return {
    group,
    dispose() {
      draw.dispose();
      built.dispose();
      group.removeFromParent();
    },
  };
}
