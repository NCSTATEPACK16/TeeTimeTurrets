/** Smoke check for the HUD's hole number: the locator names the hole whose tee-to-green line is nearest. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HolesJson } from '@gcs/level-schema';
import { HoleLocator } from '../../src/level/holeLocator';
import { uiConfig } from '../../src/ui/uiConfig';

const HOLES = (JSON.parse(readFileSync(new URL('../../public/levels/tee-time-links/holes.json', import.meta.url), 'utf8')) as HolesJson).holes;

describe('HoleLocator on Tee Time Links', () => {
  it('names every hole from its own tee and from halfway to its green', () => {
    for (const hole of HOLES) {
      expect(new HoleLocator(HOLES).locate(hole.tee.x, hole.tee.z)?.number, `tee of ${hole.number}`).toBe(hole.number);
      const mid = { x: (hole.tee.x + hole.green.x) / 2, z: (hole.tee.z + hole.green.z) / 2 };
      expect(new HoleLocator(HOLES).locate(mid.x, mid.z)?.number, `middle of ${hole.number}`).toBe(hole.number);
    }
  });

  it('names no hole far from every one, and keeps the held hole near a tie', () => {
    const far = HOLES[0]!.tee;
    const locator = new HoleLocator(HOLES);
    expect(locator.locate(far.x + 5000, far.z + 5000)).toBeNull();

    // Two parallel holes 40 m apart; a cart that drifts just past the midline keeps the first.
    const pair = [
      { number: 1, par: 4, tee: { x: 0, z: 0 }, green: { x: 0, z: -300 }, pin: { x: 0, z: -300 } },
      { number: 2, par: 4, tee: { x: 40, z: 0 }, green: { x: 40, z: -300 }, pin: { x: 40, z: -300 } },
    ];
    const near = new HoleLocator(pair);
    expect(near.locate(5, -150)?.number).toBe(1);
    expect(near.locate(22, -150)?.number).toBe(1);
    expect(near.locate(20 + uiConfig.holeLocator.switchMarginM, -150)?.number).toBe(2);
  });
});
