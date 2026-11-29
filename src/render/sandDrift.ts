import { SurfaceId } from "../sim/surfaces";

/**
 * Stage 3.5b's sand drift: wisps of sand the wind lifts off the bunkers near the camera. Render
 * only. A few times a second it tries some random points round the camera and, where one lands on
 * sand, lets a low, faint puff go down-wind through the effects layer's smoke pool, which caps it.
 *
 * DOM- and three-free, so it is tested with a fake emitter.
 */

export interface DriftEmitter {
  sandDrift(x: number, y: number, z: number, dx: number, dz: number): void;
}

export interface SandDriftOptions {
  readonly surfaceAt: (x: number, z: number) => SurfaceId;
  readonly heightAt: (x: number, z: number) => number;
  readonly random: () => number;
  /** 0 off; 1 the full rate (`QualityPreset.ambientLife`). */
  readonly amount: number;
}

/** Metres round the camera that drift is looked for in. */
export const DRIFT_RANGE_M = 70;
/** Seconds between tries at the full rate. */
const TRY_S = 0.1;
/** Points tried per go. */
const SAMPLES = 5;
/** The wind's direction over the course, unit length: from the south-west. */
const WIND_X = 0.83;
const WIND_Z = 0.56;

export class SandDrift {
  private readonly options: SandDriftOptions;
  private clock = 0;

  constructor(options: SandDriftOptions) {
    this.options = options;
  }

  /** Returns how many wisps went this frame. */
  update(dt: number, cameraX: number, cameraZ: number, emitter: DriftEmitter): number {
    const { amount, random, surfaceAt, heightAt } = this.options;
    if (amount <= 0) return 0;
    this.clock += dt * amount;
    let emitted = 0;
    while (this.clock >= TRY_S) {
      this.clock -= TRY_S;
      for (let i = 0; i < SAMPLES; i++) {
        // Uniform over the disc: the square root keeps the far ring as dense as the near one.
        const r = Math.sqrt(random()) * DRIFT_RANGE_M;
        const a = random() * Math.PI * 2;
        const x = cameraX + Math.cos(a) * r;
        const z = cameraZ + Math.sin(a) * r;
        if (surfaceAt(x, z) !== SurfaceId.Sand) continue;
        // Gusts: the direction wanders a little, the strength more.
        const gust = 0.6 + random() * 0.8;
        const turn = (random() - 0.5) * 0.5;
        const dx = (WIND_X * Math.cos(turn) - WIND_Z * Math.sin(turn)) * gust;
        const dz = (WIND_X * Math.sin(turn) + WIND_Z * Math.cos(turn)) * gust;
        emitter.sandDrift(x, heightAt(x, z), z, dx, dz);
        emitted++;
      }
    }
    return emitted;
  }
}
