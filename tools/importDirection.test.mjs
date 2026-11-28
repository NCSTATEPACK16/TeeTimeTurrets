import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Which way imports may point, in one table.
 *
 * - The simulation (`src/sim/**`, `src/physics/**`) is the deterministic, DOM-free half that a
 *   server can run as is. It imports nothing from the client's layers or from `three`, type-only
 *   imports included: a type is how a value's shape leaks in first, and a preset or setting read
 *   by the sim would let a player's comfort choice change a match.
 * - Nothing under `src/**` or `tools/**` (Apache-2.0) imports `server/**` (AGPL-3.0-or-later).
 *   AGPL code may depend on Apache code, never the reverse (`LICENSES.md`).
 *
 * Every specifier is resolved against its file, so `../../render/x` and `./../ui/y` are caught as
 * readily as `../render/x`.
 *
 * Test files are not read. The sim's integration tests drive a real `Sim` through the client's
 * own input sources (`src/input/ScriptedInputSource`) and check its colour and part tables against
 * the render side's, which is the point of them; they ship in no build. A stray `three` in one
 * still fails the suite, because Vitest runs it in the node environment.
 */

const RULES = [
  {
    name: "the simulation imports no client layer, three or server",
    roots: ["src/sim", "src/physics"],
    forbidden: ["src/render", "src/ui", "src/app", "src/entities", "src/input", "src/audio", "server", "three"],
  },
  {
    name: "Apache-2.0 code imports no AGPL-3.0 code",
    roots: ["src", "tools"],
    forbidden: ["server"],
  },
];

const SOURCE = /\.(ts|mts|mjs|js)$/;

function files(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") out.push(...files(path));
    } else if (SOURCE.test(path) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

/** Every module specifier in `text`: static imports, re-exports, side-effect and dynamic imports. */
function specifiers(text) {
  const out = [];
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
  for (const match of text.matchAll(pattern)) out.push(match[1]);
  return out;
}

/**
 * The repo-relative target of `spec` imported from `file`, with `/` separators: a path for a
 * relative specifier, the package name for a bare one (`three/examples/x` -> `three`).
 */
function target(file, spec) {
  if (spec.startsWith(".")) return relative(".", normalize(join(dirname(file), spec))).split(sep).join("/");
  if (spec.startsWith("/")) return spec.slice(1);
  return spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
}

function breaks(rule, file, text) {
  return specifiers(text)
    .map((spec) => target(file, spec))
    .filter((to) => rule.forbidden.some((bad) => to === bad || to.startsWith(`${bad}/`)));
}

function offenders(rule) {
  const found = [];
  for (const root of rule.roots) {
    for (const file of files(root)) {
      for (const to of breaks(rule, file, readFileSync(file, "utf8"))) found.push(`${file} -> ${to}`);
    }
  }
  return found;
}

describe("import direction", () => {
  for (const rule of RULES) {
    it(rule.name, () => {
      expect(offenders(rule)).toEqual([]);
    });
  }

  it("reads the real tree", () => {
    expect(files("src/sim").length).toBeGreaterThan(60);
    expect(files("src/physics").length).toBeGreaterThan(0);
    expect(files("tools").length).toBeGreaterThan(15);
    // Real files carry real imports, so an empty parse would show here.
    expect(specifiers(readFileSync("src/sim/world.ts", "utf8")).length).toBeGreaterThan(10);
  });

  it("catches a planted import of each kind", () => {
    const [sim, licence] = RULES;
    const file = "src/sim/world.ts";
    expect(breaks(sim, file, 'import * as THREE from "three";')).toEqual(["three"]);
    expect(breaks(sim, file, 'import { X } from "three/examples/jsm/x.js";')).toEqual(["three"]);
    expect(breaks(sim, file, 'import type { Settings } from "../app/settings";')).toEqual(["src/app/settings"]);
    expect(breaks(sim, "src/sim/a/b.ts", 'export { Q } from "../../render/quality";')).toEqual(["src/render/quality"]);
    expect(breaks(sim, file, 'const m = await import("../ui/hud");')).toEqual(["src/ui/hud"]);
    expect(breaks(licence, "tools/smoke.mjs", 'import "../server/room.ts";')).toEqual(["server/room.ts"]);
    // And lets the allowed directions through.
    expect(breaks(sim, file, 'import { mulberry32 } from "./rng";')).toEqual([]);
    expect(breaks(sim, file, 'import RAPIER from "@dimforge/rapier3d-compat";')).toEqual([]);
    expect(breaks(sim, "src/physics/Ballistics.ts", 'import type { Vec3 } from "../sim/vec";')).toEqual([]);
  });
});
