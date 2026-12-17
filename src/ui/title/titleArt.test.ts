import { describe, expect, it } from "vitest";
import { cartSvg } from "./titleArt";

describe("cart art", () => {
  it("draws the Range Cannon on the roof by default, firing when asked", () => {
    const svg = cartSvg({ firing: true, driving: true, speedLines: false });
    expect(svg).toContain('class="mn-cannon mn-cannon-pitch"');
    expect(svg).toMatch(/mn-cannon-kick|mn-drum|mn-needle-go|mn-feed/);
    expect(svg).toContain("mn-flash");
    expect(svg).not.toContain("mn-arm"); // the old windmilling club arm is gone
  });

  it("a cannon that is not firing stands still", () => {
    const svg = cartSvg({ firing: false, driving: true, speedLines: false });
    expect(svg).toContain("mn-cannon");
    expect(svg).not.toMatch(/mn-(cannon-pitch|cannon-kick|drum|needle-go|feed|flash)/);
  });

  it("free drive's carts carry no turret at all", () => {
    const svg = cartSvg({ firing: false, turret: false, driving: true, speedLines: false });
    expect(svg).not.toMatch(/mn-(cannon|flash|feed)/);
    expect(svg).not.toContain("#C84B31"); // the cannon's red body
  });
});
