import type * as THREE from "three";

/**
 * A world point to CSS pixels on a `width` x `height` view through `camera`, into `out`. False, and
 * `out` untouched, when the point is behind the camera or off the view. `scratch` is the caller's, so
 * a frame allocates nothing.
 *
 * `RenderScene.projectToScreen` is this with the game's camera and canvas size; it lives apart so the
 * tap-to-lock smoke (`ui/tapTargets.test.ts`) projects carts with the same arithmetic in node.
 */
export function projectPoint(
  camera: THREE.Camera,
  width: number,
  height: number,
  x: number,
  y: number,
  z: number,
  scratch: THREE.Vector3,
  out: { x: number; y: number },
): boolean {
  scratch.set(x, y, z).project(camera);
  if (scratch.z > 1) return false;
  if (Math.abs(scratch.x) > 1 || Math.abs(scratch.y) > 1) return false;
  out.x = (scratch.x * 0.5 + 0.5) * width;
  out.y = (1 - (scratch.y * 0.5 + 0.5)) * height;
  return true;
}
