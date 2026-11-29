/**
 * Packs the CC0 Kenney particle sprites in `art/textures-src/fx/` into the effects atlas the game
 * loads over its painted one (`src/render/spriteAtlas.ts`):
 *
 *   public/textures/fx/fx-atlas.png   512 x 256, eight 128 px cells in a 4 x 2 grid
 *
 * Kenney's sprites are grey on opaque black, made for additive blending. The atlas is white on
 * transparent, tinted per sprite, so each source becomes white with its luminance as alpha. Cells
 * with no source stay transparent, and the painted cell shows through (`AUTHORED_CELLS`).
 *
 * Deterministic: the same sources give the same file. Needs ImageMagick's `convert`.
 *
 * Usage: node tools/textures/packFxAtlas.mjs   (or: npm run pack:fx)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = join(ROOT, "art/textures-src/fx");
const OUT = join(ROOT, "public/textures/fx/fx-atlas.png");
const CELL = 128;
const COLS = 4;
const ROWS = 2;

/** Cell index (SpriteFrame order) to source. Must match `AUTHORED_CELLS` in src/render/spriteAtlas.ts. */
const CELLS = {
  0: "kenney_smoke_04.png", // Puff
  1: "kenney_smoke_08.png", // Smoke
  2: "kenney_star_09.png", // Flash
  5: "kenney_circle_03.png", // Ring
  6: "kenney_dirt_02.png", // Clump
};

mkdirSync(dirname(OUT), { recursive: true });
const args = ["-size", `${CELL * COLS}x${CELL * ROWS}`, "xc:none"];
for (const [cell, file] of Object.entries(CELLS)) {
  const i = Number(cell);
  const x = (i % COLS) * CELL;
  const y = Math.floor(i / COLS) * CELL;
  // ( source -> grey -> resized ) as alpha under a white fill, then placed in its cell.
  args.push(
    "(",
    join(SRC, file),
    "-alpha", "off",
    "-colorspace", "Gray",
    "-filter", "Lanczos",
    "-resize", `${CELL}x${CELL}!`,
    "(", "+clone", "-fill", "white", "-colorize", "100", ")",
    "+swap",
    "-alpha", "off",
    "-compose", "CopyOpacity",
    "-composite",
    ")",
    "-geometry", `+${x}+${y}`,
    "-compose", "Over",
    "-composite",
  );
}
args.push("-strip", "-define", "png:exclude-chunks=date,time", `PNG32:${OUT}`);
execFileSync("convert", args, { stdio: "inherit" });
console.log(`wrote ${OUT}`);
