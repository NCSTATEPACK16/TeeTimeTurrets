/**
 * Plays one short arena match headless, from the title to the results screen, and fails on any page
 * error on the way. The check that Rapier stays healthy for a whole match in a real browser, which
 * the Vitest suite (Node, no title prefetch) cannot be.
 *
 * Opt-in, like `npm run smoke`: a 15 s match takes about 100 s of wall time under software GL in a
 * cloud container, so it is not part of `npm test` or any stage checkpoint (AGENTS.md, 60 s cap).
 *
 * It tees off the moment the title is up, on purpose: that is what overlapped the title's Rapier
 * prefetch with `Sim.create`'s and corrupted the world (`src/sim/physicsInit.ts`). It dismisses the
 * first-play controls card, which otherwise pauses the match.
 *
 * Usage: npm run smoke:match                      (serves `dist` itself; run `npm run build` first)
 *        node tools/matchRun.mjs http://localhost:5173   (against a server you are running)
 */
import { spawn } from "node:child_process";
import puppeteer from "puppeteer";

const PORT = 4174;
const URL = process.argv[2] ?? `http://localhost:${PORT}`;
const MATCH_S = 15;
const OWNS_SERVER = process.argv[2] === undefined;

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

// --no-sandbox and friends: see tools/sceneGate.mjs's launch for why, and why it is safe here.
const browser = await puppeteer.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 960, height: 540 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
page.on("error", (e) => errors.push(`page crashed: ${e}`));

const started = Date.now();
await page.goto(`${URL.replace(/\/$/, "")}/?match=${MATCH_S}`, { waitUntil: "load" });
await page.waitForFunction(() => window.__teetimeturrets !== undefined, { timeout: 60000 });
await page.evaluate(() => {
  document.querySelector('#screens [data-act="tee"]').click();
  document.querySelector('#screens .mn-card[data-ride="turrets"]').click();
  document.querySelector('#screens [data-act="start"]').click();
});
await page.waitForFunction(() => window.__teetimeturrets.screen === "match", { timeout: 120000 });
await page
  .waitForFunction(() => document.querySelector(".match-overlay .btn--primary") !== null, { timeout: 5000 })
  .then(() => page.evaluate(() => document.querySelector(".match-overlay .btn--primary").click()))
  .catch(() => {
    /* no controls card: a returning player */
  });

let result = "timed out";
try {
  await page.waitForFunction(() => window.__teetimeturrets.screen === "matchResults", { timeout: 400000, polling: 1000 });
  result = "reached the results screen";
} catch (e) {
  if (errors.length === 0) errors.push(String(e).split("\n")[0]);
}
const ticks = await page.evaluate(() => window.__teetimeturrets.sim?.tickCount).catch(() => null);
await browser.close().catch(() => {});

const seconds = ((Date.now() - started) / 1000).toFixed(0);
console.log(`match: ${result} after ${ticks} ticks, ${seconds} s wall`);
for (const e of errors.slice(0, 5)) console.log(`  error: ${e}`);
const ok = result === "reached the results screen" && errors.length === 0;
console.log(ok ? "PASS" : `FAIL (${errors.length} errors)`);
process.exit(ok ? 0 : 1);
