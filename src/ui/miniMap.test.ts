import { describe, expect, it } from "vitest";
import { radarPoint } from "./miniMap";

describe("the minimap's radar point", () => {
  it("puts whatever is dead ahead of the cart straight up, and pins far things to the rim", () => {
    const out = { x: 0, y: 0, pinned: false };
    // Cart.ts drives along (cos h, sin h): 50 m ahead at three headings is always straight up.
    for (const h of [0, 1.1, -2.5]) {
      radarPoint(Math.cos(h) * 50, Math.sin(h) * 50, h, 0.5, 70, out);
      expect(out.x).toBeCloseTo(0, 6);
      expect(out.y).toBeCloseTo(-25, 6);
      expect(out.pinned).toBe(false);
    }
    // 100 m to the cart's right (heading 0 is +x, so right is +z) lands right of centre.
    radarPoint(0, 100, 0, 0.5, 70, out);
    expect(out.x).toBeCloseTo(50, 6);
    expect(out.y).toBeCloseTo(0, 6);
    // 400 m behind is pinned to the bottom of the rim.
    radarPoint(-400, 0, 0, 0.5, 70, out);
    expect(out.pinned).toBe(true);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.y).toBeCloseTo(70, 6);
  });
});
