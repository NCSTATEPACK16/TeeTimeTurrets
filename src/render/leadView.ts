import type { Vec3 } from "../sim/world";

/**
 * The aim help's lead for one frame (shooting spec §6, UI-SPEC H21): the spot to put the ring on, and
 * where the target goes on the way there. Filled by the match screen from `Sim.assist`, drawn by
 * `entities/LeadMarks.ts`. No three here, so the UI layer can fill one.
 */
export interface LeadView {
  /** There is a lead to show this frame. */
  shown: boolean;
  /** The lead on the ground. */
  x: number;
  y: number;
  z: number;
  /** A shot fired now would hit (`assist.ts`'s `onTarget`): the marks turn green. */
  onTarget: boolean;
  /** Points on the ground along the target's predicted path, `LEAD_DOTS` of them made once: the first `dotCount`. */
  dots: Vec3[];
  dotCount: number;
}

/** Path dots between the target and its lead. */
export const LEAD_DOTS = 6;

export function createLeadView(): LeadView {
  return {
    shown: false,
    x: 0,
    y: 0,
    z: 0,
    onTarget: false,
    dots: Array.from({ length: LEAD_DOTS }, () => ({ x: 0, y: 0, z: 0 })),
    dotCount: 0,
  };
}
