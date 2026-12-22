import type RAPIER from '@dimforge/rapier3d-compat';
// The arena's clubhouse colliders, in graph space: one table for both games.
import { KIT_SHAPES, SINK_M } from '../../../../../src/sim/clubhouse';
import type { ClubhouseSite } from '../level/clubhouseSite';
import { physicsConfig } from './physicsConfig';
import type { Rapier } from './world';

/**
 * The clubhouse as fixed colliders: Turrets' `KIT_SHAPES.clubhouse` boxes and flagpole, each from
 * `SINK_M` below the base to its top, on one fixed body at the site, turned by its yaw. The
 * building's base stands at `baseY`, the terrain height under the site (env/clubhouse.ts draws it
 * there too).
 */
export function createClubhouseColliders(
  R: Rapier,
  world: RAPIER.World,
  site: ClubhouseSite,
  baseY: number,
): RAPIER.RigidBody {
  const half = site.yaw / 2;
  const body = world.createRigidBody(
    R.RigidBodyDesc.fixed()
      .setTranslation(site.x, baseY, site.z)
      .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }),
  );
  const { friction, restitution } = physicsConfig.clubhouse;
  for (const shape of KIT_SHAPES.clubhouse) {
    const hy = (shape.top + SINK_M) / 2;
    const cy = shape.top - hy;
    const desc =
      shape.kind === 'box'
        ? R.ColliderDesc.cuboid((shape.maxX - shape.minX) / 2, hy, (shape.maxZ - shape.minZ) / 2).setTranslation(
            (shape.minX + shape.maxX) / 2,
            cy,
            (shape.minZ + shape.maxZ) / 2,
          )
        : R.ColliderDesc.cylinder(hy, shape.radius).setTranslation(shape.x, cy, shape.z);
    world.createCollider(desc.setFriction(friction).setRestitution(restitution), body);
  }
  return body;
}
