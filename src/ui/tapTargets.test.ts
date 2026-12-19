import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createAimFeel } from "../input/aimAssist";
import { mergeIntents } from "../input/MatchInput";
import { TouchPad } from "../input/touchPad";
import { BASE_FOV_DEG } from "../render/cameraTrauma";
import { chasePose } from "../render/chaseCamera";
import { projectPoint } from "../render/projectPoint";
import { arenaFromHole } from "../sim/arena";
import { fixedHoleSpec } from "../sim/course";
import { neutralIntent } from "../sim/intent";
import { NO_KILLER, teamOf } from "../sim/matchConfig";
import { Sim } from "../sim/world";
import { NAMEPLATE_HEIGHT } from "./plateState";
import { TapTargets } from "./tapTargets";

/**
 * Smoke for Beginner's tap a target (shooting spec §5 and §6): a tap on a cart's screen position locks
 * that cart, on either half of the screen, and a tap on open ground locks nothing. A real `Sim` on
 * Beginner; the game's chase camera (`chasePose`, `BASE_FOV_DEG`) and the game's projection
 * (`projectPoint`, which `RenderScene.projectToScreen` is) on a phone-sized view; the carts' screen
 * capsules from `TapTargets`, as the nameplate pass fills them; a `TouchPad` tap through the merge.
 * The lock is read off the sim, which decides it: an ally tapped stays unlocked, and Tab still cycles.
 */

const W = 844;
const H = 390;
const DEG = Math.PI / 180;

describe("Beginner: tap a cart to lock it", () => {
  it("locks the cart tapped on either half, not an ally, nothing on open ground, and Tab still cycles", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 3, handicap: "beginner", countdownS: 60 });
    try {
      const pad = new TouchPad();
      pad.resize(W);
      const targets = new TapTargets(sim.bots.length);
      pad.picker = (x, y) => targets.pick(x, y);
      const keys = neutralIntent();
      const idle = neutralIntent();
      const merged = neutralIntent();
      const feel = createAimFeel();
      const tick = (n = 1): void => {
        for (let i = 0; i < n; i++) {
          sim.step(mergeIntents(keys, idle, pad.sample(46), feel, "touch", merged));
          pad.endTick();
          keys.aimDelta = 0;
          keys.nextTarget = false;
        }
      };

      // Frozen in the countdown, where carts neither drive nor fire. Rigs 1 and 3 are enemies and rig 2
      // an ally. The enemies are parked 25 m out, 45° either side of the turret: outside touch's 28°
      // cone, so nothing locks them by itself. The ally is 20 m out at 15°.
      expect([teamOf(1), teamOf(2), teamOf(3)]).toEqual([1, 0, 1]);
      const me = sim.cart;
      const park = (rig: number, offDeg: number, distM: number): void => {
        const at = sim.rigs[rig]!.cart.position;
        const a = me.turretYaw + offDeg * DEG;
        at.x = me.position.x + Math.cos(a) * distM;
        at.z = me.position.z + Math.sin(a) * distM;
      };
      park(1, 45, 25);
      park(3, -45, 25);
      park(2, 15, 20);
      // The countdown's own lock, on the enemies' spawn ahead, is let go by turning away and back.
      keys.aimDelta = Math.PI;
      tick();
      keys.aimDelta = -Math.PI;
      tick(5);
      expect(sim.assist.lock).toBe(NO_KILLER);

      // The game's camera on the player, and each bot's capsule from the nameplate projection.
      const camera = new THREE.PerspectiveCamera(BASE_FOV_DEG, W / H, 0.1, 1000);
      const eye = { x: 0, y: 0, z: 0 };
      const look = { x: 0, y: 0, z: 0 };
      chasePose(sim.currentCart, eye, look);
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(look.x, look.y, look.z);
      camera.updateMatrixWorld();
      const scratch = new THREE.Vector3();
      const project = (x: number, y: number, z: number, out: { x: number; y: number }): boolean =>
        projectPoint(camera, W, H, x, y, z, scratch, out);
      for (let i = 0; i < sim.bots.length; i++) {
        const at = sim.rigs[i + 1]!.cart.position;
        targets.place(i, project, at.x, at.y, at.z, NAMEPLATE_HEIGHT);
      }
      const onScreen = (x: number, y: number, z: number): { x: number; y: number } => {
        const p = { x: 0, y: 0 };
        expect(project(x, y, z, p)).toBe(true);
        return p;
      };
      const cartAt = (rig: number) => {
        const at = sim.rigs[rig]!.cart.position;
        return onScreen(at.x, at.y, at.z);
      };
      const tap = (p: { x: number; y: number }): number => {
        pad.down(4, p.x, p.y);
        tick();
        pad.up(4, p.x, p.y);
        tick();
        return sim.assist.lock;
      };

      // Open ground: the fairway 12 m out on rig 1's bearing, 13 m short of it. Rig 1 is the nearest
      // cart on screen, so only the tap's reach keeps it from being named.
      const g = me.turretYaw + 45 * DEG;
      const gx = me.position.x + Math.cos(g) * 12;
      const gz = me.position.z + Math.sin(g) * 12;
      const ground = onScreen(gx, sim.playfield.heightAt(gx, gz), gz);
      const enemyRight = cartAt(1);
      const enemyLeft = cartAt(3);
      const ally = cartAt(2);
      console.log(
        `screen px: ground (${ground.x.toFixed(0)}, ${ground.y.toFixed(0)}), enemy rig 1 (${enemyRight.x.toFixed(0)}, ${enemyRight.y.toFixed(0)}), ` +
          `enemy rig 3 (${enemyLeft.x.toFixed(0)}, ${enemyLeft.y.toFixed(0)}), ally rig 2 (${ally.x.toFixed(0)}, ${ally.y.toFixed(0)})`,
      );
      // One enemy on the aim half and one on the drive half: a tap counts on either.
      expect(enemyRight.x).toBeGreaterThan(W / 2);
      expect(enemyLeft.x).toBeLessThan(W / 2);

      expect(tap(ground)).toBe(NO_KILLER);
      expect(tap(enemyRight)).toBe(1);
      expect(tap(enemyLeft)).toBe(3);
      // The UI names the ally; the sim will not lock it.
      expect(tap(ally)).toBe(3);
      // Open ground leaves a lock as it is.
      expect(tap(ground)).toBe(3);
      // Tab still cycles: to the right of rig 3 is rig 1.
      keys.nextTarget = true;
      tick();
      expect(sim.assist.lock).toBe(1);
    } finally {
      sim.dispose();
    }
  });
});
