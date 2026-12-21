/**
 * Smoke for the touch layout (shooting step 4, UI-SPEC H15): on a landscape phone (844 x 390) and an
 * iPad (1180 x 820), no two touch controls overlap, none sits under the HUD, every one is on screen,
 * and every one is at least Apple's 44 pt.
 *
 * One quick headless load: a Beginner match on an emulated touch screen, so the touch layout and the
 * caddie chip are up from the countdown. No single moment shows every control (CANCEL only while a
 * shot is held, MORTAR only while one is held, the stick and FIRE only while the cart can drive), so
 * the check shows them all at once, and fills the HUD to its fullest (five kill-feed lines, the
 * longest status line, the longest caddie toast), measures, and moves on to the next size. Nameplates, the
 * lead tag and the lock box ride on the carts and are left out. The resting stick, though drawn
 * faint and never touched, counts as a control: it says where driving is.
 *
 * Opt-in, like `npm run smoke` (AGENTS.md, testing policy): not part of `npm test`.
 *
 * Usage: npm run smoke:touch                                (builds, then serves `dist` itself)
 *        node tools/touchLayout.mjs http://localhost:5173   (against a server you are running)
 *
 * Most of its time is the match starting, about 13 s in a headless browser with no GPU: building the
 * course's ground and the shaders, on the main thread. The measuring takes about a second.
 */
import { spawn } from "node:child_process";
import puppeteer from "puppeteer";

const PORT = 4175;
const URL = process.argv[2] ?? `http://localhost:${PORT}`;
const OWNS_SERVER = process.argv[2] === undefined;
const VIEWS = [
  { name: "phone", width: 844, height: 390 },
  { name: "iPad", width: 1180, height: 820 },
];
/** Apple's least touch target, pt; CSS px are points on an iPhone or iPad. */
const MIN_TARGET = 44;
/** Every touch control: the eleven `[data-touch]` buttons and the stick. */
const CONTROLS = ["brake", "fire", "cancel", "putter", "iron", "driver", "caddie", "mortar", "horn", "map", "pause", "stick"];

const started = Date.now();
const lap = (what) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)} s] ${what}`);
// --no-sandbox and friends: see tools/sceneGate.mjs's launch for why, and why it is safe here.
// Launched while the server starts, not after: the two take about a second each.
const launching = puppeteer.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});
let server = null;
if (OWNS_SERVER) {
  server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  process.on("exit", () => {
    try {
      process.kill(-server.pid);
    } catch {
      /* already gone */
    }
  });
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      if ((await fetch(URL)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error(`preview server did not start at ${URL}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

const browser = await launching;
lap("browser and server up");
const failures = [];
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: VIEWS[0].width, height: VIEWS[0].height, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("teetimeturrets.settings", JSON.stringify({ version: 4, seenControls: true, handicap: "beginner" }));
  });
  await page.goto(`${URL}/?match=60`, { waitUntil: "load" });
  // Polled every 100 ms rather than per frame: a headless frame takes over half a second.
  await page.waitForFunction(() => window.__teetimeturrets !== undefined && document.querySelector('#screens [data-act="tee"]'), {
    timeout: 30000,
    polling: 100,
  });
  lap("title up");
  await page.evaluate(() => {
    document.querySelector('#screens [data-act="tee"]').click();
    document.querySelector('#screens [data-act="start"]').click();
  });
  // The match decides touch is the input (a coarse pointer) and lays the HUD out for it: the real
  // classes, set by MatchScreen, not by this check. A match takes most of this check's time to
  // start headless: the course is built on the main thread.
  await page.waitForFunction(() => document.body.classList.contains("touch-play"), { timeout: 40000, polling: 100 });
  lap("match up, touch layout on");

  for (const view of VIEWS) {
    await page.setViewport({ width: view.width, height: view.height, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    // The layout is CSS alone, so reading a box after the resize lays the page out at the new size:
    // no frame needs to be drawn first.
    const found = await page.evaluate(measure);
    console.log(`${view.name} ${found.width}x${found.height} (pointer: coarse ${found.coarse})`);
    if (found.width !== view.width || found.height !== view.height) failures.push(`${view.name}: measured at ${found.width}x${found.height}`);
    for (const c of found.controls) console.log(`  control ${c.name.padEnd(8)} ${box(c)}`);
    for (const h of found.hud) console.log(`  hud     ${h.name.padEnd(8)} ${box(h)}`);
    const missing = CONTROLS.filter((name) => !found.controls.some((c) => c.name === name));
    if (missing.length > 0) failures.push(`${view.name}: not on screen: ${missing.join(", ")}`);
    for (const c of found.controls) {
      if (c.left < 0 || c.top < 0 || c.right > view.width || c.bottom > view.height) failures.push(`${view.name}: ${c.name} is off screen (${box(c)})`);
      if (c.name !== "stick" && Math.min(c.right - c.left, c.bottom - c.top) < MIN_TARGET) failures.push(`${view.name}: ${c.name} is under ${MIN_TARGET} px (${box(c)})`);
    }
    for (let i = 0; i < found.controls.length; i++) {
      for (let j = i + 1; j < found.controls.length; j++) {
        const a = found.controls[i];
        const b = found.controls[j];
        if (overlap(a, b)) failures.push(`${view.name}: ${a.name} overlaps ${b.name} (${box(a)} / ${box(b)})`);
      }
      for (const h of found.hud) {
        const a = found.controls[i];
        if (overlap(a, h)) failures.push(`${view.name}: ${a.name} is under the HUD's ${h.name} (${box(a)} / ${box(h)})`);
      }
    }
  }
  if (errors.length > 0) failures.push(`page errors: ${errors.join(" | ")}`);
} finally {
  await browser.close();
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
if (failures.length > 0) {
  console.log(`\nFAIL (${seconds} s)`);
  for (const f of failures) console.log(`  ${f}`);
  process.exit(1);
}
console.log(`\nPASS (${seconds} s): no two touch controls overlap, none is under the HUD, all on screen and at least ${MIN_TARGET} px`);
process.exit(0);

function overlap(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function box(r) {
  return `x ${Math.round(r.left)}..${Math.round(r.right)} y ${Math.round(r.top)}..${Math.round(r.bottom)}`;
}

/** In the page: every control shown at once and the HUD at its fullest, then their boxes. */
function measure() {
  const layer = document.querySelector(".touch-controls");
  for (const node of layer.querySelectorAll("[hidden]")) node.hidden = false;
  const feed = document.getElementById("kill-feed");
  const lines = ["YOU ▸ BOT 3", "BOT 4 ▸ BOT 1", "BOT 7 DROWNED", "BOT 2 ▸ BOT 5", "BOT 6 ▸ YOU"].map((text, i) => {
    const node = document.createElement("div");
    node.className = `kill-feed__line kill-feed__line--${i % 2 === 0 ? "ally" : "enemy"}`;
    node.textContent = text;
    return node;
  });
  feed.replaceChildren(...lines);
  // The longest status line (hudState.ts's out-of-bounds warning) and the longest toast (assistHud.ts).
  document.getElementById("hud-status").textContent = "OUT OF BOUNDS — GET BACK INSIDE THE STAKES · −1 HP in 3s";
  const toast = document.querySelector(".caddie-toast");
  toast.hidden = false;
  toast.textContent = "Caddie off · The CADDIE chip brings it back";

  const shown = (node) => {
    if (node.closest("[hidden]") !== null) return false;
    for (let n = node; n !== null; n = n.parentElement) if (getComputedStyle(n).display === "none") return false;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const rect = (name, node) => {
    const r = node.getBoundingClientRect();
    return { name, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const controls = [];
  for (const node of layer.querySelectorAll("[data-touch]")) if (shown(node)) controls.push(rect(node.dataset.touch, node));
  const stick = layer.querySelector(".touch-stick");
  if (shown(stick)) controls.push(rect("stick", stick));
  const hud = [];
  const parts = [
    ["score", "#hud-scoreboard"],
    ["flags", "#hud-flags"],
    ["health", ".hud-card--health"],
    ["balls", ".hud-card--ammo"],
    ["status", "#hud-status"],
    ["minimap", ".mini-map"],
    ["toast", ".caddie-toast"],
  ];
  for (const [name, selector] of parts) {
    const node = document.querySelector(selector);
    if (node !== null && shown(node)) hud.push(rect(name, node));
  }
  feed.querySelectorAll(".kill-feed__line").forEach((node, i) => {
    if (shown(node)) hud.push(rect(`feed ${i + 1}`, node));
  });
  return { width: innerWidth, height: innerHeight, coarse: matchMedia("(pointer: coarse)").matches, controls, hud };
}
