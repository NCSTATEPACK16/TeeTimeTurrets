/**
 * Headless smoke check for the layer the unit tests cannot reach: the real browser path from a
 * key event, through KeyboardMouseSource and the InputSource interface, into Sim, and back out
 * to the HUD and the renderer.
 *
 * This is NOT the `tools/sceneGate.mjs` the roadmap asks for in Phase 1 -- there is no geometry
 * baseline and no perceptual diff here. It answers a narrower question: does the thing actually
 * boot and respond to a human pressing keys. Everything about whether the *physics* is right is
 * settled by `npm test` and `npm run probe`, per the AGENTS.md rule that a render check is never
 * evidence about simulation.
 *
 * Usage: npm run smoke  (builds, serves dist, drives it, tears the server down)
 *        node tools/smoke.mjs http://localhost:5173   (against an already-running server)
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import puppeteer from "puppeteer";

const PORT = 4173;
const URL = process.argv[2] ?? `http://localhost:${PORT}`;
const SHOT = resolve(process.argv[3] ?? "tools/.smoke-out/cart.png");
/** Only manage a server if the caller did not point us at one they are running themselves. */
const OWNS_SERVER = process.argv[2] === undefined;

let server = null;
if (OWNS_SERVER) {
  // A server already answering here would be tested in place of this build: see sceneGate.mjs.
  if (await isServing(URL)) throw new Error(`something is already serving ${URL}; stop it and rerun`);
  server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  await waitForServer(URL, 20000);
}

/** The whole process group: `npx` -> `sh` -> `vite`, and killing `npx` alone orphans `vite`. */
function stopServer() {
  if (server === null) return;
  try {
    process.kill(-server.pid);
  } catch {
    /* already gone */
  }
  server = null;
}

process.on("exit", stopServer);

async function isServing(url) {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`preview server did not start at ${url}`);
}

/** A page number for a detail string: page.evaluate turns NaN into null, and null.toFixed throws. */
const fixed = (v, digits = 2) => (typeof v === "number" ? v.toFixed(digits) : String(v));

const failures = [];
function check(name, ok, detail = "") {
  const status = ok ? "PASS" : "FAIL";
  console.log(`  ${status} - ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures.push(name);
}

/**
 * True once the player's cart shows a charge, false after 3 s without one. Only the iron and the
 * driver have a gauge to fill: a held putter streams and its charge stays at 0.
 */
function chargeBuilt() {
  return page
    .waitForFunction(() => window.__teetimeturrets.sim.cart.charge > 0, { timeout: 3000, polling: 16 })
    .then(() => true)
    .catch(() => false);
}

/**
 * True once the game has seen the held trigger, false after 3 s without a sign of it. A gauge club
 * shows a charge; the putter fires on the press, and `Cart.fire` starts the reload whether or not
 * the pool had a ball to give, so a reload that started is the putter's sign. Pressed only from a
 * ready trigger (`reloaded`), so a reload still running from the last shot cannot pass for one.
 *
 * A trigger is held until this, not for a wall-clock time: on a slow renderer a hold that starts
 * and ends between two ticks' input samples is a press the game never saw.
 */
function triggerSeen() {
  return page
    .waitForFunction(
      () => {
        const { cart } = window.__teetimeturrets.sim;
        return cart.charge > 0 || cart.reloadRemaining > 0;
      },
      { timeout: 3000, polling: 16 },
    )
    .then(() => true)
    .catch(() => false);
}

/** Resolves once the player's cart has reloaded: a gauge fills, and a putter fires, only then. */
function reloaded() {
  return page.waitForFunction(() => window.__teetimeturrets.sim.cart.reloadRemaining <= 0, { timeout: 10000, polling: 16 });
}

/**
 * Presses and releases a trigger until a shot leaves, at most `tries` times, and says what happened.
 *
 * Retried because of a game behaviour, not a harness one: with eight carts firing, the ball pool
 * is often entirely in flight, and `Sim.resolveShot` then refunds the round and fires nothing
 * (measured headlessly: exhausted on over half of all ticks from 2.3 s in). A refusal shows as a
 * trigger the game saw and a shot count that did not move, and is reported in the detail rather
 * than read as the input path failing.
 */
async function fireUntilAShotLeaves(press, release, tries = 10) {
  let refused = 0;
  let seen = false;
  for (let i = 0; i < tries; i++) {
    await reloaded();
    const before = (await read()).shotsFired;
    await press();
    seen = await triggerSeen();
    await release();
    // Read in the same poll that sees the shot leave. `ballY` is the player's highest ball in flight
    // (the player's own: bots fire from the first second, so any ball says nothing about the
    // player's shot). `launchY` is where the ball left, off the player's latest `shot` event, which
    // carries the muzzle point `resolveShot` put the ball at: by the time a poll on a slow renderer
    // sees the shot, the putter's worm burner can already be on the grass. `ballPool` is
    // TS-private, not hidden.
    const left = await page
      .waitForFunction(
        (n) => {
          const { sim } = window.__teetimeturrets;
          if (sim.stats.shotsFired === n) return false;
          let ballY = null;
          for (const b of sim.ballPool.all) {
            if (b.state !== "flying" || b.firedBy !== 0) continue;
            const y = b.body.translation().y;
            if (ballY === null || y > ballY) ballY = y;
          }
          let launchY = null;
          for (let s = sim.events.total - 1; s >= sim.events.oldest; s--) {
            const e = sim.events.at(s);
            if (e.kind === "shot" && e.actor === 0) {
              launchY = e.y;
              break;
            }
          }
          return { ballY, launchY };
        },
        { timeout: 2000, polling: 16 },
        before,
      )
      .then((handle) => handle.jsonValue())
      .catch(() => null);
    if (left) return { fired: true, seen, refused, ...left };
    if (!seen) return { fired: false, seen, refused, ballY: null, launchY: null };
    refused++;
  }
  return { fired: false, seen, refused, ballY: null, launchY: null };
}

/** Resolves once the sim has stepped `seconds` more of match time: wall time says nothing here. */
async function waitForSimSeconds(seconds) {
  const until = (await page.evaluate(() => window.__teetimeturrets.sim.match.remaining)) - seconds;
  await page.waitForFunction((t) => window.__teetimeturrets.sim.match.remaining <= t, { timeout: 20000, polling: 50 }, until);
}

/** Hold a key for a wall-clock duration, so the fixed-step loop sees it across many ticks. */
async function hold(page, key, ms) {
  await page.keyboard.down(key);
  await new Promise((r) => setTimeout(r, ms));
  await page.keyboard.up(key);
}

/**
 * Hold a key until `reached(arg)` is true in the page, then let it go; false if it never got there.
 * For a hold whose purpose is an amount of sim motion: `GameLoop` steps at most 0.25 s of sim a
 * frame, so a wall-clock hold buys fewer ticks the slower the renderer (a third as many at
 * SwiftShader's 0.8 s a frame).
 */
async function holdUntil(key, reached, arg, timeoutMs = 20000) {
  await page.keyboard.down(key);
  const ok = await page
    .waitForFunction(reached, { timeout: timeoutMs, polling: 16 }, arg)
    .then(() => true)
    .catch(() => false);
  await page.keyboard.up(key);
  return ok;
}

/**
 * Resolves once `frames` more animation frames have run and `minMs` of wall time has passed. For
 * render-side easing, which moves once a drawn frame and by at most 0.1 s of easing a frame
 * (`MatchScreen`'s MAX_FRAME_SECONDS), so a wall-clock wait on a slow renderer spans a frame or two.
 * On a slow renderer every frame draws; on a fast one `minMs` is the longer wait.
 */
function waitForFrames(frames, minMs) {
  return page.evaluate(
    (frames, minMs) =>
      new Promise((resolve) => {
        const start = performance.now();
        let drawn = 0;
        const next = () => {
          drawn++;
          if (drawn >= frames && performance.now() - start >= minMs) resolve();
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    frames,
    minMs,
  );
}

// --no-sandbox/--disable-setuid-sandbox/--disable-dev-shm-usage: see tools/sceneGate.mjs's launch
// call for why these are needed on CI/build containers and why dropping the OS sandbox is fine
// here (the only page ever loaded is this repo's own built output on localhost).
const browser = await puppeteer.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });

const consoleErrors = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
page.on("pageerror", (e) => consoleErrors.push(String(e)));

// A new profile has 0 coins since Stage 8 (app/profile.ts), and the clubhouse renders an option the
// player cannot afford as a disabled button, which a click does nothing to. The CLUBHOUSE checks buy
// a paint and a tyre (900 + 1100 coins today), so the page boots with `?coins=N`, the play-tester's
// grant `main.ts` reads once on load.
const COIN_GRANT = 5000;
const bootUrl = new globalThis.URL(URL);
bootUrl.searchParams.set("coins", String(COIN_GRANT));

console.log(`=== BOOT (${bootUrl.href}) ===`);
// "load", not "networkidle0": on a software-rendered GPU (SwiftShader, as in a cloud container)
// the title backdrop keeps the main thread busy enough that Chrome never reports the network idle,
// though nothing is in flight. The `__teetimeturrets` wait below is the real readiness check.
await page.goto(bootUrl.href, { waitUntil: "load" });
await page.waitForFunction(() => window.__teetimeturrets !== undefined, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 600));

const canvas = await page.evaluate(() => {
  const el = document.querySelector("canvas");
  return el ? { w: el.width, h: el.height } : null;
});
check("canvas present and sized", canvas !== null && canvas.w > 0 && canvas.h > 0, canvas && `${canvas.w}x${canvas.h}`);

// The game now boots to the title screen rather than straight into a hole (Phase 1.75), so every
// in-round check below has to get through it first. That is worth asserting rather than skipping
// past: the title is the first screen a player ever sees.
console.log("=== TITLE SCREEN ===");
const title = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll("#screens [data-title-menu] .mn-btn")];
  return {
    screen: window.__teetimeturrets.screen,
    labels: buttons.map((b) => b.textContent.trim()),
    disabled: buttons.map((b) => b.disabled),
    simBeforePlay: window.__teetimeturrets.sim,
    version: document.querySelector("#screens .mn-version")?.textContent ?? null,
  };
});
check("boots to the title screen", title.screen === "title", title.screen);
// The Clubhouse Sunset front door: TEE OFF leads to Choose Your Ride, and the other screens keep
// their buttons.
check(
  "shows the title's four actions",
  JSON.stringify(title.labels) === JSON.stringify(["Tee Off", "Clubhouse", "Settings", "Multiplayer"]),
  title.labels.join(" / "),
);
// ROADMAP.md: buttons for unbuilt screens are visibly disabled, not dead or absent. MULTIPLAYER is
// the one still to come.
check(
  "built screens are live and unbuilt ones are disabled, not absent",
  JSON.stringify(title.disabled) === JSON.stringify([false, false, false, true]),
  JSON.stringify(title.disabled),
);
check("no sim exists before a ride is chosen", title.simBeforePlay === null, String(title.simBeforePlay));
check("shows a version string", typeof title.version === "string" && title.version.length > 0, title.version);

console.log("=== CHOOSE YOUR RIDE ===");
await page.click('#screens [data-act="tee"]');
const rides = await page.evaluate(() => {
  const cards = [...document.querySelectorAll("#screens .mn-card")];
  return {
    ids: cards.map((c) => c.dataset.ride),
    picked: cards.filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.dataset.ride),
    visible: !document.querySelector('#screens [data-view="ride"]').hidden,
  };
});
check("TEE OFF opens Choose Your Ride", rides.visible, String(rides.visible));
check(
  "the rides are Turrets and Target Range, then free drive's Chill and Joyride",
  JSON.stringify(rides.ids) === JSON.stringify(["turrets", "range", "chill", "joyride"]),
  rides.ids.join(" / "),
);
check("Turrets is picked first", JSON.stringify(rides.picked) === JSON.stringify(["turrets"]), rides.picked.join());
await page.keyboard.press("Escape");
check(
  "Esc goes back to the title",
  await page.evaluate(() => !document.querySelector('#screens [data-view="title"]').hidden),
  "",
);

// The arena from the title: TEE OFF, then TEE OFF again with Turrets picked.
const playArena = () =>
  page.evaluate(() => {
    document.querySelector('#screens [data-act="tee"]').click();
    document.querySelector('#screens .mn-card[data-ride="turrets"]').click();
    document.querySelector('#screens [data-act="start"]').click();
  });

console.log("=== PLAY (the arena) ===");
// Eighteen holes routed and blended into one heightfield, built for the first time here, so this
// is the one boot path in the file that earns a generous timeout.
await playArena();
await page.waitForFunction(() => window.__teetimeturrets.screen === "match", { timeout: 30000 });

// A fresh profile has never seen the controls, so the first match opens on the controls card,
// frozen. Measured as the clock not moving across real time, since a card over a running match
// would read the same in a screenshot.
await page.waitForFunction(() => document.querySelector(".match-overlay__title") !== null, { timeout: 30000 }).catch(() => {});
const card = await page.evaluate(async () => {
  const { sim } = window.__teetimeturrets;
  const before = sim.match.remaining;
  await new Promise((r) => setTimeout(r, 1500));
  return {
    title: document.querySelector(".match-overlay__title")?.textContent ?? null,
    frozen: sim.match.remaining === before,
    remaining: sim.match.remaining,
  };
});
check("a first match opens on the controls card", card.title === "CONTROLS", `${card.title}`);
check("the match is frozen while the controls card is up", card.frozen === true, `${card.remaining}`);
await page.evaluate(() => {
  [...document.querySelectorAll(".match-overlay .btn")].find((b) => b.textContent === "GOT IT").click();
});
check(
  "dismissing the card remembers it",
  (await page.evaluate(() => JSON.parse(localStorage.getItem("teetimeturrets.settings") ?? "{}").seenControls)) === true,
);
// Until the clock moves, no input can: on a software-rendered GPU the match's first frames compile
// shaders for seconds, and a fixed sleep here once let the whole DRIVE hold land before the first
// tick. Wait for the sim itself to have stepped.
await page.waitForFunction(
  () => {
    const { sim } = window.__teetimeturrets;
    return sim !== null && sim.match.remaining < sim.match.durationS - 0.1;
  },
  { timeout: 60000, polling: 100 },
);
// Stage 4 (#52): the match is fought inside the arena zone, so both teams must open inside it. Read
// off the live sim's own zone, so a page that built none fails rather than passing vacuously.
const spawned = await page.evaluate(() => {
  const { sim } = window.__teetimeturrets;
  const carts = [sim.cart, ...sim.bots];
  return { zone: sim.zone !== null, carts: carts.length, inside: carts.filter((c) => sim.zone?.contains(c.position.x, c.position.z)).length };
});
check("both teams spawn inside the arena zone", spawned.zone && spawned.carts === 8 && spawned.inside === 8, `${spawned.inside}/${spawned.carts} inside, zone ${spawned.zone}`);
const arena = await page.evaluate(() => ({
  screen: window.__teetimeturrets.screen,
  teamScoreHidden: document.getElementById("hud-team-score").hidden,
  teamScoreText: document.getElementById("hud-team-score").textContent,
  pointsHidden: document.getElementById("hud-points").hidden,
}));
check("PLAY starts the match screen", arena.screen === "match", arena.screen);
// index.html ships #hud-team-score empty and hidden, so non-empty text can only be drawHud's.
check(
  "the HUD shows a non-empty team score",
  arena.teamScoreHidden === false && arena.teamScoreText.length > 0,
  `hidden=${arena.teamScoreHidden} text="${arena.teamScoreText}"`,
);
check("the HUD shows the kills readout", arena.pointsHidden === false, `hidden=${arena.pointsHidden}`);

const read = () =>
  page.evaluate(() => {
    const { sim, render } = window.__teetimeturrets;
    const plates = [...document.querySelectorAll("#nameplates .nameplate")];
    // The first plate the per-frame path has shown. A plate is built `hidden = true` with no
    // transform, fill or distance, so everything read off it can only have been written by
    // Nameplates.setPlate, never by the constructor.
    const shown = plates.find((p) => p.hidden === false) ?? null;
    return {
      club: sim.cart.equippedClub,
      ammo: sim.cart.ammo,
      charge: sim.cart.charge,
      // The player's shots that put a ball in the air. Unlike ammo, a pickup cannot move it, so a
      // shot and a landed ball collected in the same window cannot cancel out.
      shotsFired: sim.stats.shotsFired,
      health: sim.cart.health.hp,
      dead: sim.cart.dead,
      bots: sim.bots.length,
      nameplates: plates.length,
      shownPlateTransform: shown?.style.transform ?? null,
      shownPlateFillWidth: shown?.querySelector(".nameplate-fill")?.style.width ?? null,
      shownPlateDistance: shown?.querySelector(".nameplate-distance")?.textContent ?? null,
      shownPlateClass: shown?.className ?? null,
      hudCombatHidden: document.getElementById("hud-combat").hidden,
      hudAmmo: document.getElementById("ammo-count").textContent,
      cart: { ...sim.cart.position },
      heading: sim.cart.heading,
      turretOffset: sim.cart.turretOffset,
      camera: render ? { x: render.camera.position.x, z: render.camera.position.z } : null,
      pointerLocked: document.pointerLockElement === document.querySelector("canvas"),
      hudClub: document.getElementById("hud-club").textContent,
      timer: document.getElementById("hud-timer").textContent,
    };
  });

// No unit test can see a course whose geometry has gone NaN in the *bundle*: the sim keeps
// running and the renderer clears to sky colour. That shipped once, when `WOODS_OFFSET_M` read an
// uninitialised constant across an import cycle (src/sim/terrain.ts), and only the bundle's
// module order reproduced it.
console.log("=== COURSE GEOMETRY IS FINITE ===");
const geometry = await page.evaluate(() => {
  const { course, render } = window.__teetimeturrets;
  const bad = [];
  const finite = (v) => typeof v === "number" && Number.isFinite(v);
  course.holes.forEach((hole, i) => {
    for (const b of hole.bunkers) {
      if (!finite(b.x) || !finite(b.z) || !finite(b.radiusX) || !finite(b.radiusZ) || !finite(b.rotation)) {
        bad.push(`hole ${i} bunker`);
      }
    }
    for (const poly of hole.water) {
      for (const p of poly.points) if (!finite(p.x) || !finite(p.z)) bad.push(`hole ${i} water`);
    }
    for (const p of [hole.tee, hole.cup, hole.green]) {
      if (!finite(p.x) || !finite(p.z)) bad.push(`hole ${i} anchor`);
    }
  });
  // Every mesh the match scene holds, not one named ground mesh: the course ground is tiled.
  let meshes = 0;
  let vertices = 0;
  let nanVertexComponents = 0;
  render.scene.traverse((o) => {
    const position = o.isMesh ? o.geometry?.getAttribute("position") : null;
    if (!position) return;
    meshes++;
    vertices += position.count;
    for (let i = 0; i < position.array.length; i++) if (!Number.isFinite(position.array[i])) nanVertexComponents++;
  });
  return { bad: bad.slice(0, 6), badCount: bad.length, meshes, vertices, nanVertexComponents };
});
check(
  "every hole's placed hazards have finite coordinates",
  geometry.badCount === 0,
  geometry.badCount === 0 ? "18 holes" : `${geometry.badCount}: ${geometry.bad.join(", ")}`,
);
// Guard against the check below passing vacuously on an empty scene.
check("the match scene holds ground geometry", geometry.vertices > 10000, `${geometry.meshes} meshes, ${geometry.vertices} vertices`);
check("no mesh in the match scene has NaN vertices", geometry.nanVertexComponents === 0, `${geometry.nanVertexComponents} NaN components`);

// The dev hook's frame readout (engine/frameStats.ts), read off a running match: a window of real
// frames, a positive frame time, and the renderer's draw calls for the last one.
const perf = await page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 500));
  return window.__teetimeturrets.perf;
});
check(
  "the dev hook reports frame time and draw calls",
  perf.frames > 10 && perf.frameMs > 0 && perf.workMs > 0 && perf.drawCalls > 0,
  `${perf.frames} frames, ${perf.frameMs.toFixed(1)} ms a frame, ${perf.workMs.toFixed(1)} ms work, ${perf.drawCalls} draws`,
);

// Since bots got their minds (Stage 1.8) they close on the player's spawn and kill an idle cart
// in well under the time these checks take -- 7 HP to 0 during the FIRE section, twice in two
// runs. A dead cart takes no input, so every control check below would really be asking whether
// the bots missed. The harness holds the player at full health until MATCH OVER; nothing checked
// in between is about health.
console.log("  (harness) the player's cart is held at full health until MATCH OVER");
await page.evaluate(() => {
  window.__smokeKeepAlive = setInterval(() => {
    const cart = window.__teetimeturrets.sim?.cart;
    if (cart && !cart.dead) cart.health.hp = cart.health.max;
  }, 16);
});

const boot = await read();

console.log("=== DRIVE (W) ===");
await hold(page, "KeyW", 1600);
await new Promise((r) => setTimeout(r, 150));
const driven = await read();
const moved = Math.hypot(driven.cart.x - boot.cart.x, driven.cart.z - boot.cart.z);
check("cart moves under throttle", moved > 3, `${moved.toFixed(1)} m`);
// `y` arrives as null when the page's value was NaN (page.evaluate serialises through JSON).
check(
  "cart does not fall through the world",
  Number.isFinite(driven.cart.y) && driven.cart.y > -20,
  `y=${Number.isFinite(driven.cart.y) ? driven.cart.y.toFixed(2) : String(driven.cart.y)}`,
);

console.log("=== STEER (A) ===");
await hold(page, "KeyA", 700);
const steered = await read();
check("steering turns the chassis", Math.abs(steered.heading - driven.heading) > 0.1, `${(steered.heading - driven.heading).toFixed(2)} rad`);

console.log("=== TURRET (E) ===");
// Held until the turret is TURRET_SWING rad off the chassis, not for a fixed time, because the
// camera check below needs the two far apart to tell which one the camera follows. A 500 ms hold
// gave 0.8 rad on a real GPU and 0.4 rad on SwiftShader. On SwiftShader the key-up lands a few
// frames after the poll sees the threshold, and the turret stops near 2 rad: anything short of a
// full turn keeps the two apart. Bounded by holdUntil's timeout, so a turret that does not turn
// still fails here.
const TURRET_SWING = 0.8;
await holdUntil("KeyE", (target) => Math.abs(window.__teetimeturrets.sim.cart.turretOffset) >= target, TURRET_SWING);
const aimed = await read();
check("aiming swings the turret off the chassis", Math.abs(aimed.turretOffset) > 0.1, `offset ${aimed.turretOffset.toFixed(2)} rad`);
check("aiming does not steer the cart", Math.abs(aimed.heading - steered.heading) < 0.05, `${(aimed.heading - steered.heading).toFixed(3)} rad`);

console.log("=== TURRET CAMERA ===");
// The chase camera sits behind the turret, not the chassis (render/chaseCamera.ts). Its unit test
// covers the pose math; this is the rendered camera, read after it has had time to ease in: at
// least 1.5 s, and at least 6 frames, which leave 1% of the eye's lag on a renderer slow enough
// that every frame eases the 0.1 s maximum. The turret is TURRET_SWING or more off the chassis
// here, so the two answers are far apart.
await waitForFrames(6, 1500);
const framed = await read();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// Since Stage 4 (#51) the eye sits CHASE_SIDE (0.7 m) to the turret's right at CHASE_DISTANCE
// (6.3 m) back, so the camera-to-cart bearing runs atan(0.7 / 6.3) to the turret's left by design.
// Added back, so this still measures which yaw the camera follows.
const CHASE_SIDE_ANGLE = Math.atan2(0.7, 6.3);
const lookYaw = Math.atan2(framed.cart.z - framed.camera.z, framed.cart.x - framed.camera.x) + CHASE_SIDE_ANGLE;
const offTurret = Math.abs(wrap(lookYaw - (framed.heading + framed.turretOffset)));
const offChassis = Math.abs(wrap(lookYaw - framed.heading));
check(
  "the camera looks along the turret, not the chassis",
  offTurret < 0.15 && offChassis > 0.4,
  `turret ${fixed(framed.turretOffset)} rad off the chassis; camera ${fixed(offTurret)} rad off the turret, ${fixed(offChassis)} rad off the chassis`,
);

console.log("=== CLUB SELECT (2, then 1) ===");
// A new profile is level 1, and the driver unlocks at level 2 (Stage 8: `kitFor` in
// sim/upgrades.ts, `Cart.applyKit`), so 3 does nothing here and the clubs to select are the putter
// the cart spawns with and the iron. Select away and back, so the putter check cannot pass on a
// cart that simply spawned with it; each check asserts the club it moved from. Read after the sim
// has stepped, not after a wall-clock pause. index.html ships `#hud-club` reading DRIVER, so only
// drawHud can write IRON or PUTTER there.
const beforeSelect = await read();
await page.keyboard.press("Digit2");
await waitForSimSeconds(0.05);
const iron = await read();
check(
  "2 selects the iron, and the HUD follows",
  beforeSelect.club !== "iron" && iron.club === "iron" && iron.hudClub === "IRON",
  `${beforeSelect.club} -> ${iron.club} / ${iron.hudClub}`,
);
await page.keyboard.press("Digit1");
await waitForSimSeconds(0.05);
const putter = await read();
check("1 selects the putter", iron.club !== "putter" && putter.club === "putter", `${iron.club} -> ${putter.club}`);
check("HUD shows the equipped club", putter.hudClub === "PUTTER", putter.hudClub);

console.log("=== FIRE (F) ===");
// Counted in shots that left, not in ammo: buckets and landed balls refill ammo, and a cart parked
// next to the ball it just fired picks it straight back up.
const cartBeforeShot = putter.cart;
const fShot = await fireUntilAShotLeaves(
  () => page.keyboard.down("KeyF"),
  () => page.keyboard.up("KeyF"),
);
const shot = await read();
check(
  "F fires a ball",
  fShot.fired,
  `trigger ${fShot.seen ? "seen" : "never seen"}, ${fShot.refused} refused by a full pool`,
);
check("the player's own ball is in flight", fShot.ballY !== null, `y=${fShot.ballY}`);
check(
  "the ball leaves from above the ground under the cart",
  fShot.launchY !== null && fShot.launchY > cartBeforeShot.y,
  `left at y=${fShot.launchY?.toFixed(2)} vs cart y=${cartBeforeShot.y.toFixed(2)}`,
);

console.log("=== COMBAT HUD ===");
check("health and ammo are always visible", shot.hudCombatHidden === false);
check("the ammo card matches the sim", shot.hudAmmo === String(shot.ammo), `${shot.hudAmmo} vs ${shot.ammo}`);

console.log("=== MOUSE FIRE (pointer lock) ===");
// The left button is the main trigger, and it only counts while the canvas holds the pointer lock
// (input/KeyboardMouseSource.ts), so the click that takes the lock must not also fire. Counted in
// shots rather than ammo: the cart is sitting next to the ball it just fired, and picks it up.
// On the iron from here: its gauge shows a trigger the game saw even when a full pool refuses the
// shot, and the putter has no gauge to show it with.
await page.keyboard.press("Digit2");
await new Promise((r) => setTimeout(r, 150));
const beforeLock = await read();
check("2 selects the iron", beforeLock.club === "iron", beforeLock.club);
check("the pointer starts unlocked", beforeLock.pointerLocked === false, `${beforeLock.pointerLocked}`);
// Held across real sim time before it is let go, as a person's click is: a click whose down and up
// both land between two ticks cannot fire whatever the guard does, so it would prove nothing. The
// charge is read mid-hold as well as the shots after it, since a full pool can refuse the shot.
// From a ready trigger: a gauge does not fill while reloading, so a click seen then would read 0.
await reloaded();
await page.mouse.move(640, 400);
await page.mouse.down({ button: "left" });
await waitForSimSeconds(0.3);
const midClick = await read();
await page.mouse.up({ button: "left" });
await page
  .waitForFunction(() => document.pointerLockElement === document.querySelector("canvas"), { timeout: 3000, polling: 50 })
  .catch(() => {});
await waitForSimSeconds(0.5); // for a stray shot to show
const locked = await read();
check("clicking the canvas takes the pointer lock", locked.pointerLocked === true, `${locked.pointerLocked}`);
check(
  "the click that takes the lock does not fire",
  midClick.charge === 0 && locked.shotsFired === beforeLock.shotsFired,
  `charge ${midClick.charge} mid-click, ${beforeLock.shotsFired} -> ${locked.shotsFired} shots`,
);

const leftShot = await fireUntilAShotLeaves(
  () => page.mouse.down({ button: "left" }),
  () => page.mouse.up({ button: "left" }),
);
check(
  "the left button fires",
  leftShot.fired,
  `trigger ${leftShot.seen ? "seen" : "never seen"}, ${leftShot.refused} refused by a full pool`,
);

// Right-click while charging cancels the shot. Asserted on the charge while the left button is still
// held -- a held iron otherwise keeps its gauge full. Not on "the release then fires nothing": that
// check was written, and stayed green with the cancel disabled, because the full pool refused the
// shot the release did make.
await reloaded();
await page.mouse.down({ button: "left" });
const cancelCharged = await chargeBuilt();
await page.mouse.down({ button: "right" });
await page.mouse.up({ button: "right" });
await waitForSimSeconds(0.2);
const heldAfterCancel = await read();
await page.mouse.up({ button: "left" });
check(
  "a right-click drops the charge while the trigger is still held",
  cancelCharged && heldAfterCancel.charge === 0,
  `charge ${cancelCharged ? "built" : "never built"}, then ${heldAfterCancel.charge}`,
);

console.log("=== PAUSE (Esc) ===");
// Esc while the pointer is locked: the browser may spend the key on releasing the lock, and the
// page pauses on either path. Frozen means the clock does not move across real time.
await page.keyboard.press("Escape");
await page.waitForFunction(() => document.querySelector(".match-overlay__title")?.textContent === "PAUSED", { timeout: 5000 }).catch(() => {});
const paused = await page.evaluate(async () => {
  const { sim } = window.__teetimeturrets;
  const before = sim.match.remaining;
  await new Promise((r) => setTimeout(r, 1000));
  return {
    title: document.querySelector(".match-overlay__title")?.textContent ?? null,
    frozen: sim.match.remaining === before,
    unlocked: document.pointerLockElement === null,
    sliders: document.querySelectorAll(".match-overlay .settings__slider").length,
  };
});
check("Esc pauses the match", paused.title === "PAUSED", `${paused.title}`);
check("a paused match does not tick", paused.frozen === true);
check("the pause menu frees the pointer so its buttons can be clicked", paused.unlocked === true);
check("the pause menu carries the settings", paused.sliders === 4, `${paused.sliders} sliders`);
await page.evaluate(() => {
  [...document.querySelectorAll(".match-overlay .btn")].find((b) => b.textContent === "RESUME").click();
});
await page.waitForFunction(() => document.pointerLockElement === document.querySelector("canvas"), { timeout: 3000, polling: 50 }).catch(() => {});
const resumed = await page.evaluate(async () => {
  const { sim } = window.__teetimeturrets;
  const before = sim.match.remaining;
  await new Promise((r) => setTimeout(r, 1000));
  return {
    overlay: document.querySelector(".match-overlay") !== null,
    ticking: sim.match.remaining < before,
    locked: document.pointerLockElement === document.querySelector("canvas"),
  };
});
check("RESUME closes the menu and the clock runs again", resumed.overlay === false && resumed.ticking === true);
check("RESUME takes the pointer back", resumed.locked === true, `${resumed.locked}`);

// Swing the turret off-axis for the screenshot: dead astern the barrel is foreshortened to nothing.
// The cart keeps the iron from MOUSE FIRE; a new profile cannot select the driver (CLUB SELECT).
await hold(page, "KeyE", 620);
await new Promise((r) => setTimeout(r, 250));
mkdirSync(dirname(SHOT), { recursive: true });
await page.screenshot({ path: SHOT });
console.log(`  screenshot -> ${SHOT}`);

console.log("=== NAMEPLATES ===");
// H13's data source is remote cart positions (docs/UI-SPEC.md): the player's own cart is never
// plated, so there is one plate per bot.
check("one nameplate per remote cart", shot.nameplates === shot.bots && shot.bots > 0, `${shot.nameplates} plates, ${shot.bots} bots`);

// Wait for the per-frame path to show a plate: that needs a bot on screen and inside coarse
// range, which only the bots' own driving can bring about. Bounded, because bots that never
// arrive are exactly the regression this exists to catch.
const onScreen = await page
  .waitForFunction(() => [...document.querySelectorAll("#nameplates .nameplate")].some((p) => p.hidden === false), {
    timeout: 60000,
    polling: 250,
  })
  .then(() => true)
  .catch(() => false);
check("a bot closes until its plate is on screen", onScreen);

const plated = await read();
// The browser's CSSOM normalises the trailing unitless "0" in translate3d(...) to "0px".
const transformMatch = plated.shownPlateTransform?.match(/translate3d\(([-\d.]+)px, ([-\d.]+)px, 0(?:px)?\)/) ?? null;
check(
  "a shown plate's transform places it inside the viewport",
  transformMatch !== null &&
    Number(transformMatch[1]) >= 0 &&
    Number(transformMatch[1]) <= canvas.w &&
    Number(transformMatch[2]) >= 0 &&
    Number(transformMatch[2]) <= canvas.h,
  `${plated.shownPlateTransform}`,
);
check("a shown plate's health fill is a percentage width", /^\d+%$/.test(plated.shownPlateFillWidth ?? ""), `${plated.shownPlateFillWidth}`);
// The tier grammar from src/ui/plateState.ts: whole metres under 100, `~` and a multiple of 25 out
// to coarse range. A shown plate is inside that range, so an empty string is a failure.
check("a shown plate carries a distance in the tier grammar", /^~?\d+ m$/.test(plated.shownPlateDistance ?? ""), `${plated.shownPlateDistance}`);
check("a shown plate carries a team class", /nameplate-(ally|enemy)/.test(plated.shownPlateClass ?? ""), `${plated.shownPlateClass}`);

// A point far behind the chase camera along the cart's own heading is behind the near plane.
const behindCamera = await page.evaluate(() => {
  const { render, sim } = window.__teetimeturrets;
  const out = { x: 0, y: 0 };
  const p = sim.cart.position;
  return render.projectToScreen(p.x - Math.cos(sim.cart.heading) * 100000, p.y, p.z - Math.sin(sim.cart.heading) * 100000, out);
});
check("a point far behind the camera projects as not visible", behindCamera === false, `${behindCamera}`);

// The ground is the course's, not the match's (render/courseDressing.ts): marked here, and its first
// tile -- a far level, which only a full dispose ever frees -- watched, so the rematch and the title
// can show the ground was handed on intact.
await page.evaluate(() => {
  const ground = window.__teetimeturrets.render.courseGround;
  window.__smokeGround = { ground, disposed: false };
  ground.group.children[0].geometry.addEventListener("dispose", () => (window.__smokeGround.disposed = true));
});
console.log("=== MATCH OVER ===");
await page.evaluate(() => clearInterval(window.__smokeKeepAlive));
// Written on `sim.match.remaining`, the clock itself: `sim.matchTimeRemaining` is a getter with no
// setter, and page.evaluate's sloppy mode would swallow the assignment silently. One tick short of
// zero rather than `match.finish()`, so `Match.tick` ends the match the way a real one ends.
const lockedAtBuzzer = await read();
await page.evaluate(() => {
  window.__teetimeturrets.sim.match.remaining = 1 / 60;
});
await page.waitForFunction(() => window.__teetimeturrets.screen === "matchResults", { timeout: 20000 });
await new Promise((r) => setTimeout(r, 300));
// docs/TEST-AND-SPEC-PITFALLS.md §5: a held pointer lock leaves the results screen unclickable for
// anyone who aimed with the mouse. Only a check if the lock was held when the buzzer went. Two
// things release it -- the match screen's input source on exit, and the results screen on entry --
// and this asserts the outcome, so it goes red only with both gone.
check("the pointer is still locked when the match ends", lockedAtBuzzer.pointerLocked === true, `${lockedAtBuzzer.pointerLocked}`);
check(
  "the pointer lock is released once the results screen shows",
  (await page.evaluate(() => document.pointerLockElement)) === null,
);
const over = await page.evaluate(() => ({
  screen: window.__teetimeturrets.screen,
  bots: window.__teetimeturrets.sim.bots.length,
  headline: document.querySelector(".arena-results__title")?.textContent ?? null,
  scores: [...document.querySelectorAll(".arena-results__score-value")].map((el) => el.textContent),
  mvp: document.querySelector(".arena-results__mvp")?.textContent ?? null,
  rowNames: [...document.querySelectorAll(".arena-results__row-name")].map((el) => el.textContent),
}));
check("the clock running out routes to the results screen", over.screen === "matchResults", over.screen);
// MatchResultsScreen builds this markup fresh in enter(), so non-empty text is deriveScoreboard's.
check("results names a winner", (over.headline ?? "").length > 0, String(over.headline));
check(
  "results shows both teams' strokes",
  over.scores.length === 2 && over.scores[0].startsWith("US ") && over.scores[1].startsWith("THEM "),
  JSON.stringify(over.scores),
);
check("results names an MVP", (over.mvp ?? "").startsWith("MVP"), String(over.mvp));
check(
  "results lists the whole roster, player first",
  over.rowNames.length === over.bots + 1 && over.rowNames[0] === "YOU",
  `${JSON.stringify(over.rowNames)} for ${over.bots} bots`,
);

await page.click(".arena-results__actions .btn--primary"); // PLAY AGAIN
await page.waitForFunction(() => window.__teetimeturrets.screen === "match", { timeout: 20000 });
await new Promise((r) => setTimeout(r, 400));
const rematch = await page.evaluate(() => ({
  remaining: window.__teetimeturrets.sim.match.remaining,
  over: window.__teetimeturrets.sim.matchOver,
  sameGround: window.__teetimeturrets.render.courseGround === window.__smokeGround.ground,
  inScene: window.__smokeGround.ground.group.parent === window.__teetimeturrets.render.scene,
}));
check("PLAY AGAIN resets the match clock", rematch.remaining > 1, `${rematch.remaining}`);
check("PLAY AGAIN resets the match itself", rematch.over === false, `${rematch.over}`);
check("a rematch draws the first match's ground rather than building another", rematch.sameGround && rematch.inScene);

await page.evaluate(() => window.__teetimeturrets.screens.show("title"));
await new Promise((r) => setTimeout(r, 300));

// Leaving a match takes the ground out of its scene without freeing it.
const kept = await page.evaluate(() => ({
  disposed: window.__smokeGround.disposed,
  tiles: window.__smokeGround.ground.group.children.length,
  detached: window.__smokeGround.ground.group.parent === null,
}));
check(
  "leaving a match keeps the course ground for the next",
  kept.detached && kept.tiles > 0 && kept.disposed === false,
  `detached=${kept.detached}, ${kept.tiles} tile meshes, far tile freed=${kept.disposed}`,
);

console.log("=== SCREEN LIFECYCLE (Phase 1.75 memory gate) ===");
const leak = await page.evaluate(async () => {
  const { screens, renderer } = window.__teetimeturrets;
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

  // Two warm-up cycles first: the very first entry allocates shared, legitimately cached things
  // (shader programs, the renderer's own internals) that never come back, and counting those as
  // a leak would make the gate cry wolf on a correct implementation.
  for (let i = 0; i < 2; i++) {
    screens.show("title");
    await frame();
  }
  const before = { ...renderer.info.memory };

  for (let i = 0; i < 20; i++) {
    screens.show("title");
    await frame();
  }
  const after = { ...renderer.info.memory };
  return { before, after };
});
check(
  "20 screen entries leak no geometries",
  leak.after.geometries <= leak.before.geometries,
  `${leak.before.geometries} -> ${leak.after.geometries}`,
);
check(
  "20 screen entries leak no textures",
  leak.after.textures <= leak.before.textures,
  `${leak.before.textures} -> ${leak.after.textures}`,
);


// ROADMAP.md Phase 3.5 repeats the same gate against the clubhouse, "now run against the heaviest
// screen". It is the one that builds a cart, a podium, a shadow-mapped three-point rig and a
// floor on every entry, so a missed dispose shows up here first.
const clubhouseLeak = await page.evaluate(async () => {
  const { screens, renderer } = window.__teetimeturrets;
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

  // The clubhouse loads its backdrop GLB asynchronously, so a count taken mid-flight compares
  // "before the backdrop arrived" against "after", and reports the backdrop itself as a leak.
  // Settle first: wait until the geometry count stops moving, so both samples describe the same
  // steady state and any difference between them is a real one.
  // Stable for many consecutive frames, not merely for two: an in-flight fetch leaves the count
  // motionless while it is still on the wire, so a two-frame check returns before the backdrop
  // has arrived and samples a state the next sample will never match.
  const settle = async () => {
    let last = -1;
    let stable = 0;
    for (let i = 0; i < 600; i++) {
      await frame();
      const now = renderer.info.memory.geometries;
      stable = now === last ? stable + 1 : 0;
      last = now;
      if (stable >= 45) return;
    }
  };

  screens.show("clubhouse");
  await settle();
  const before = { ...renderer.info.memory };

  for (let i = 0; i < 20; i++) {
    screens.show("clubhouse");
    await frame();
  }
  await settle();
  return { before, after: { ...renderer.info.memory } };
});
check(
  "20 clubhouse entries leak no geometries",
  clubhouseLeak.after.geometries <= clubhouseLeak.before.geometries,
  `${clubhouseLeak.before.geometries} -> ${clubhouseLeak.after.geometries}`,
);
check(
  "20 clubhouse entries leak no textures",
  clubhouseLeak.after.textures <= clubhouseLeak.before.textures,
  `${clubhouseLeak.before.textures} -> ${clubhouseLeak.after.textures}`,
);

// The cosmetic/stat split from ROADMAP.md, asserted end to end rather than trusted: a tire is the
// one purchase that reaches the physics.
console.log("=== CLUBHOUSE ===");
const club = await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".clubhouse__category")];
  const label = (r) => r.querySelector(".clubhouse__category-label").textContent;
  return {
    screen: window.__teetimeturrets.screen,
    categories: rows.map(label),
    clubCards: [...document.querySelectorAll(".club-card__name")].map((n) => n.textContent),
    bars: [...document.querySelectorAll(".club-card")][0]
      ? [...document.querySelectorAll(".club-card")][0]
          .querySelectorAll(".club-card__stat")
          .values()
          .toArray()
          .map((n) => n.textContent)
      : [],
    coins: document.querySelector(".chip span:last-child").textContent,
    confirmDisabled: document.querySelector(".clubhouse__actions .btn--primary").disabled,
  };
});
check(
  "clubhouse lists the three categories from image 11",
  JSON.stringify(club.categories) === JSON.stringify(["TURRET SKIN", "CHASSIS PAINT", "TIRE TYPE"]),
  club.categories.join(" / "),
);
check(
  "clubhouse shows a stat card per club",
  JSON.stringify(club.clubCards) === JSON.stringify(["PUTTER", "IRON", "DRIVER"]),
  club.clubCards.join(" / "),
);
check(
  "each card carries POWER / RANGE / RELOAD",
  JSON.stringify(club.bars) === JSON.stringify(["POWER", "RANGE", "RELOAD"]),
  club.bars.join(" / "),
);
check("clubhouse shows a coin balance", /^\d+$/.test(club.coins), club.coins);
// Preview is not purchase: nothing is selected yet, so there is nothing to confirm.
check("CONFIRM is inert until something changes", club.confirmDisabled === true);

const painted = await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".clubhouse__category")];
  const before = window.__teetimeturrets.screens.activeName;
  const swatch = rows[1].querySelectorAll(".swatch")[1]; // a different chassis paint, not yet owned
  // Read before the click: a click on a disabled swatch does nothing, so a red here says why.
  const swatchDisabled = swatch.disabled;
  swatch.click();
  const confirm = document.querySelector(".clubhouse__actions .btn--primary");
  return {
    before,
    swatchDisabled,
    coins: window.__teetimeturrets.coins,
    confirmEnabled: !confirm.disabled,
    label: confirm.textContent,
  };
});
// CONFIRM is built reading "CONFIRM"; a price on it can only be `refresh` writing the pending cost.
check(
  "selecting a swatch arms CONFIRM with a price",
  painted.confirmEnabled === true && /^CONFIRM — [1-9]\d*$/.test(painted.label),
  `"${painted.label}", swatch ${painted.swatchDisabled ? "disabled" : "enabled"} at ${painted.coins} coins`,
);
check("a swatch click does not leave the clubhouse", painted.before === "clubhouse");

// The Phase 3.5 gate, end to end through the real UI: "a purchased tire type measurably changes
// cart handling, proving the cosmetic/stat split is real and not decorative". Paint is appearance
// and must NOT reach the sim; the tire must.
const tireBefore = await page.evaluate(() => window.__teetimeturrets.sim?.cart.tire ?? null);
const bought = await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".clubhouse__category")];
  const tires = rows[2].querySelectorAll(".swatch");
  tires[tires.length - 1].click(); // TURF
  const confirm = document.querySelector(".clubhouse__actions .btn--primary");
  const label = confirm.textContent;
  const coinsBefore = window.__teetimeturrets.coins;
  confirm.click();
  const coinsAfter = window.__teetimeturrets.coins;
  document.querySelector(".clubhouse__actions .btn").click(); // BACK -> title
  return { label, coinsBefore, coinsAfter };
});
await page.waitForFunction(() => window.__teetimeturrets.screen === "title", { timeout: 10000 });
await playArena();
await page.waitForFunction(() => window.__teetimeturrets.screen === "match", { timeout: 30000 });
await new Promise((r) => setTimeout(r, 400));
// TIRE_TUNING gives turf a different top speed, grip and off-road penalty from street, so the
// tire the cart is actually running is the proof the purchase reached the physics, not the menu.
const tireAfter = await page.evaluate(() => ({ tire: window.__teetimeturrets.sim.cart.tire }));
check(
  "a tire bought in the clubhouse is the tire the sim runs",
  tireAfter.tire === "turf" && tireAfter.tire !== tireBefore,
  `${tireBefore} -> ${tireAfter.tire}; "${bought.label}" took ${bought.coinsBefore} -> ${bought.coinsAfter} coins`,
);

check("no console errors during the session", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));

await browser.close();
stopServer();

console.log(`\n${failures.length === 0 ? "SMOKE PASS" : `SMOKE FAIL (${failures.length}): ${failures.join(", ")}`}`);
process.exit(failures.length === 0 ? 0 : 1);
