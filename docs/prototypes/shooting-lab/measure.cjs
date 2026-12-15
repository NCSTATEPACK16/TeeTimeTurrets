// Measures the lab's aim assist: accelerated 60 s rounds against the three moving carts. A
// scripted player shoots with no lead (Scratch), puts the ring exactly on the lead (Scratch: lead
// only; Bogey: lead + draw), or points roughly and lets Beginner lock-on do the rest, on each rig,
// parked or driving. Needs Playwright with Chromium.
//
//   ROUNDS=8 node docs/prototypes/shooting-lab/measure.cjs
//
// ROUNDS=n rounds per row (default 1); ONLY=bogey,beginner limits the rows; KNOBS='{"bogey":2,
// "beginner":4.5,"splash":3.5}' overrides the draw and divot; THREE_JS=/path/to/three.min.js (r128)
// serves three.js offline; OUT=file.json writes the rows.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const dir = __dirname;
const ROUNDS = +(process.env.ROUNDS || 1);
const KNOBS = JSON.parse(process.env.KNOBS || '{}');
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  if (process.env.THREE_JS) await page.route('**/three.min.js', (r) => r.fulfill({ path: process.env.THREE_JS, contentType: 'application/javascript' }));
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ body: '', contentType: 'text/css' }));
  await page.route('https://fonts.gstatic.com/**', (r) => r.abort());
  await page.goto('file://' + path.join(dir, 'index.html'));
  await page.waitForTimeout(1200);
  const rows = [];
  for (const drive of [false, true]) for (const rig of ['swing', 'cannon']) for (const strat of ['nolead', 'lead', 'bogey', 'beginner']) {
    if (ONLY && !ONLY.includes(strat)) continue;
    const r = await page.evaluate(({ rig, strat, drive, ROUNDS, KNOBS }) => {
      const L = window.__lab, P = L.player;
      if (KNOBS.bogey !== undefined) L.SHAPE.bogey = KNOBS.bogey; if (KNOBS.beginner !== undefined) L.SHAPE.beginner = KNOBS.beginner; if (KNOBS.splash !== undefined) L.CLUBS.iron.splash = KNOBS.splash;
      const acc = { shots: 0, cartShots: 0, hits: 0, score: 0, divots: 0, cartBy: { putter: 0, iron: 0, driver: 0 }, shotsBy: { putter: 0, iron: 0, driver: 0 } };
      let rnd = 12345; const rand = () => ((rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296);
      for (let round = 0; round < ROUNDS; round++) {
        L.setRig(rig); L.setHcp(strat === 'beginner' ? 'beginner' : strat === 'bogey' ? 'bogey' : 'scratch'); L.setCaddie(true); L.start();
        L.testDrive = drive ? { throttle: 0.6, steer: 0.35 } : null;
        let aimClock = 0, tracked = null;
        for (let i = 0; i < 3540; i++) {
          L.testFire = false;
          let best = null, bd = 1e9; for (const t of L.targets) { if (t.kind !== 'cart' || !t.active) continue; const d = Math.hypot(t.x - P.x, t.z - P.z); if (d < bd && d > 6 && d < 95) { bd = d; best = t; } }
          if (strat !== 'beginner') {
            if (best && L.act.phase === 'ready') {
              if (strat === 'nolead') { L.setClub(L.caddieClub(bd, P.club), true); P.off = Math.atan2(best.z - P.z, best.x - P.x) - P.heading; P.dist = bd; L.testFire = true; acc.cartShots++; }
              else { const s = L.caddieSolve(best); if (s) { L.setClub(s.club, true); L.aimAt(s.x, s.z); L.testFire = true; acc.cartShots++; tracked = best; } }
            } else if (tracked && strat !== 'nolead' && ['back', 'top', 'down', 'charge'].includes(L.act.phase)) {
              // Keep the ring on the lead ring through the wind-up, as a player following it would.
              const s = L.caddieSolve(tracked); if (s && s.club === P.club) L.aimAt(s.x, s.z);
            }
          } else {
            // A person points roughly at the nearest cart now and then (within 8 degrees); lock-on
            // does the rest, and they swing at whatever it locks.
            aimClock -= 1 / 60;
            if (best && !L.lock && aimClock <= 0) { P.off = Math.atan2(best.z - P.z, best.x - P.x) - P.heading + (rand() * 2 - 1) * 0.14; aimClock = 0.8; }
            if (L.lock && L.act.phase === 'ready') { L.testFire = true; if (L.lock.kind === 'cart') acc.cartShots++; }
          }
          L.step();
        }
        L.testFire = false; L.testDrive = null;
        acc.shots += L.shots; acc.hits += L.hits; acc.score += L.score; acc.divots += L.stats.divots;
        for (const k of ['putter', 'iron', 'driver']) { acc.cartBy[k] += L.stats.cartBy[k]; acc.shotsBy[k] += L.stats.shotsBy[k]; }
      }
      return { rig, strat, drive, ...acc };
    }, { rig, strat, drive, ROUNDS, KNOBS });
    rows.push(r);
    const cart = r.cartBy.putter + r.cartBy.iron + r.cartBy.driver;
    console.log(`${drive ? 'driving' : 'parked '} ${rig.padEnd(6)} ${strat.padEnd(8)} shots ${String(r.shots).padStart(4)} at carts ${String(r.cartShots).padStart(4)}  cart hits ${String(cart).padStart(3)} (${Math.round(100 * cart / Math.max(1, r.cartShots))}%)  divots ${r.divots}  other hits ${r.hits - cart - r.divots}  by club p ${r.cartBy.putter}/${r.shotsBy.putter} i ${r.cartBy.iron}/${r.shotsBy.iron} d ${r.cartBy.driver}/${r.shotsBy.driver}  score/round ${(r.score / ROUNDS).toFixed(1)}`);
  }
  const ranges = await page.evaluate(() => { const L = window.__lab, o = {}; for (const rig of ['swing', 'cannon']) o[rig] = { putter: L.rangeOf(rig, 'putter'), iron: L.rangeOf(rig, 'iron'), driver: L.rangeOf(rig, 'driver'), ironT: [L.shotFor(rig, 'iron', 20, {}).t, L.shotFor(rig, 'iron', 50, {}).t], driverT: [L.shotFor(rig, 'driver', 50, {}).t, L.shotFor(rig, 'driver', 95, {}).t], putterT: [L.shotFor(rig, 'putter', 10, {}).t, L.shotFor(rig, 'putter', 30, {}).t] }; return o; });
  console.log('ranges', JSON.stringify(ranges));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ rounds: ROUNDS, rows, ranges }, null, 1));
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
})();
