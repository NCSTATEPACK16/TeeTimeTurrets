import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTHORED_CELLS, ATLAS_COLS, ATLAS_ROWS } from "../src/render/spriteAtlas";

/**
 * Smoke check for the packed effects atlas (`tools/textures/packFxAtlas.mjs`): the committed PNG is
 * the painted atlas's size, and the packer fills exactly the cells `spriteAtlas.ts` takes from it.
 */
describe("packed effects atlas", () => {
  it("is 4 x 2 cells of 128 px, and the packer and the loader agree on which cells it fills", () => {
    const png = readFileSync("public/textures/fx/fx-atlas.png");
    // IHDR: width and height are the big-endian words at bytes 16 and 20.
    expect(png.readUInt32BE(16)).toBe(ATLAS_COLS * 128);
    expect(png.readUInt32BE(20)).toBe(ATLAS_ROWS * 128);
    expect(png.length).toBeLessThan(300 * 1024);

    const packer = readFileSync("tools/textures/packFxAtlas.mjs", "utf8");
    const block = packer.slice(packer.indexOf("const CELLS = {"), packer.indexOf("};", packer.indexOf("const CELLS = {")));
    const packed = [...block.matchAll(/^\s*(\d+):/gm)].map((m) => Number(m[1]));
    expect(packed).toEqual([...AUTHORED_CELLS]);
  });
});
