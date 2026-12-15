/* TeeTimeTurrets shooting lab. Two turret rigs built in Blender (art/shooting_rigs_kit.py,
   exported as primitive graphs into rigs.js), three clubs with golf-shot ball flights, auto power
   from where you aim, and three handicap levels of aim assist. Course, gophers and ducks are a
   stand-in hole. Cart hull, ball radius and the 60 Hz step are the game's numbers. */
{
const APP = document.getElementById('app');
const $ = (id) => document.getElementById(id);

// ---------- game numbers ----------
const DT = 1 / 60, G = 9.81, DAMP = 1 / (1 + 0.05 * DT);
// The redesign's clubs (docs/superpowers/specs/2026-12-14-shooting-rigs-design.md). `min`/`max`
// are landing distances in metres; power is chosen from where you aim, never from a held charge.
const CLUBS = {
  putter: { name: 'Putter', shot: 'Worm burner', launch: -4, vmin: 26, vmax: 26, g: 1, roll: true, reload: 0.35, dmg: 1, min: 38, max: 38, wobble: 0.5 },
  iron: { name: 'Iron', shot: 'Pitch', launch: 30, vmin: 9, vmax: 30, g: 1.4, reload: 1.0, dmg: 2, splash: 3.5, min: 10, max: 56, wobble: 1.2 },
  driver: { name: 'Driver', shot: 'Stinger', launch: 7, vmin: 22, vmax: 54, g: 0.6, reload: 1.8, dmg: 3, min: 30, max: 100, wobble: 1.0 },
};
const ORDER = ['putter', 'iron', 'driver'];
const PIVOT_F = 0.45, HULL_R = 0.9, HULL_H = 2.8, BALL_R = 0.15, ROOF_Y = 2.12;
const ROLL_LIVE = 5; // a rolling putt still hurts above this speed
const ROUND_S = 60;
const D2R = Math.PI / 180;
// Swing-O-Matic keyframes, degrees about the hub and the wrist (art/shooting_rigs_kit.py pose
// contract). `back` and `down` are seconds at a full-length swing.
const SWING = {
  putter: { top: [24, 0], fin: [-26, 0], back: 0.16, down: 0.13, follow: 0.12 },
  iron: { top: [105, 60], fin: [-110, -45], back: 0.32, down: 0.1, follow: 0.24 },
  driver: { top: [135, 70], fin: [-150, -60], back: 0.45, down: 0.1, follow: 0.3 },
};
const PURE_WINDOW = 0.25;      // let go within this long of the top (or a full gauge) for +1
const CHARGE_T = 0.3;          // Range Cannon: gauge fill time
const TEE_UP = 0.25;           // auto-tee: the next ball rises this long before the swing is ready
// Range Cannon muzzles in the recoil frame and the pitch pivot, from the kit (MUZZLE, CANNON_PIVOT).
const MUZZLE = { putter: [0, 0.13, 0.86], iron: [0, 0.04, 0.86], driver: [0, 0.04, 1.4] };
const CANNON_PIVOT_Y = 0.5;
const TEE = { x: -0.3, y: 0.31, z: 0.05 }; // the teed ball in rig space (kit BALL)
// Handicap: what the assist does, per input. Bogey slows the aim near the lead (and on touch and
// pads pulls it a little); Beginner locks on and turns the turret itself.
const HCP = ['scratch', 'bogey', 'beginner'];
const HCP_NAME = { scratch: 'Scratch', bogey: 'Bogey', beginner: 'Beginner' };
const TUNE = {
  bogey: { mouse: { friction: 0.7, magnet: 0 }, touch: { friction: 0.5, magnet: 0.12 }, pad: { friction: 0.45, magnet: 0.07 } },
  beginner: { mouse: { slew: 2.4, cone: 18 }, touch: { slew: 3.5, cone: 28 }, pad: { slew: 3.0, cone: 24 } },
};
// Shot shaping: with help on, a ball draws or fades toward where its target will be when it
// arrives, never bending harder than this (m/s^2 sideways). It rescues a near miss after the cart
// speeds up or brakes; it cannot chase one that has turned away. Scratch gets none.
const SHAPE = { scratch: 0, bogey: 2.0, beginner: 4.5 };
const CADDIE = { putter: 24, iron: 54 }; // the caddie's club: putter under 24 m, iron under 54, driver beyond

// ---------- seeded random ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(20261212);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- course layout (metres; yaw 0 = +X, north = -Z) ----------
const POND = { x: -40, z: -8, rx: 17, rz: 11 };
const inPond = (x, z, m = 0) => { const dx = (x - POND.x) / (POND.rx + m), dz = (z - POND.z) / (POND.rz + m); return dx * dx + dz * dz < 1; };
const GREENS = [{ x: 8, z: -62, r: 13, flag: [10, -64], cloth: 0xd9412b }, { x: -58, z: 48, r: 9, flag: [-57, 47], cloth: 0xf6c343 }];
const BUNKERS = [{ x: 26, z: -50, r: 5.5 }, { x: -10, z: -77, r: 4.5 }, { x: 19, z: 14, r: 5 }];
const FAIR = { ax: 0, az: 72, bx: 6, bz: -46, w: 18 };
const segDist = (px, pz, ax, az, bx, bz) => { const vx = bx - ax, vz = bz - az; const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1); return Math.hypot(px - ax - vx * t, pz - az - vz * t); };
const onFairway = (x, z) => segDist(x, z, FAIR.ax, FAIR.az, FAIR.bx, FAIR.bz) < FAIR.w;
const inBunker = (x, z, m = 0) => BUNKERS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + m);
const onGreen = (x, z, m = 0) => GREENS.some((g) => Math.hypot(x - g.x, z - g.z) < g.r + m);
const SPIGOTS = [{ x: 24, z: -73, ry: -2.3 }, { x: -48, z: 55, ry: 2.4 }, { x: 10, z: 82, ry: Math.PI }];
const LOOPS = [
  { pts: [[30, 62], [38, 20], [36, -30], [24, -84], [-8, -88], [-26, -60], [-16, -32], [-14, 4], [-22, 34], [-12, 60], [10, 58]], color: 0xf07a1a, lo: 10, hi: 19, name: 'Cart 1' },
  { pts: Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return [POND.x + Math.cos(a) * 27, POND.z + Math.sin(a) * 20]; }), color: 0xc84b31, lo: 8, hi: 15, name: 'Cart 2' },
  { pts: Array.from({ length: 12 }, (_, i) => { const a = -(i / 12) * Math.PI * 2; return [8 + Math.cos(a) * 27, -58 + Math.sin(a) * 19]; }), color: 0x9b59b6, lo: 7, hi: 16, name: 'Cart 3' },
];

const LOOP_SAMPLES = LOOPS.flatMap((l) => new THREE.CatmullRomCurve3(l.pts.map(([a, b]) => new THREE.Vector3(a, 0, b)), true).getSpacedPoints(90));

// ---------- renderer / scene ----------
const canvas = $('c');
const coarse = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.75 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd6f2);
{
  const g = new THREE.SphereGeometry(500, 24, 12), pos = g.attributes.position, col = new Float32Array(pos.count * 3), lo = new THREE.Color(0xd8f1fb), hi = new THREE.Color(0x4fa8e0), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { c.copy(lo).lerp(hi, clamp(pos.getY(i) / 260, 0, 1) ** 0.7); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
}
scene.fog = new THREE.Fog(0xcdeefa, 120, 320);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1200);
scene.add(new THREE.HemisphereLight(0xdff4ff, 0x5b7a3c, 0.66));
const sun = new THREE.DirectionalLight(0xfff0d4, 0.8);
sun.castShadow = true;
sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 260 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

// ---------- geometry helpers (merge many coloured parts into one draw) ----------
const SPH = new THREE.SphereGeometry(1, 12, 9), CYL = new THREE.CylinderGeometry(1, 1, 1, 12), BOX = new THREE.BoxGeometry(1, 1, 1), CONE = new THREE.ConeGeometry(1, 1, 10), CIRC = new THREE.CircleGeometry(1, 20);
const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function P(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(_m);
  const n = g.attributes.position.count, c = new Float32Array(n * 3), col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function merge(parts) {
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
const mesh = (parts, shadow = true, mat = MAT) => { const m = new THREE.Mesh(merge(parts), mat); m.castShadow = shadow; return m; };

// ---------- ground ----------
{
  const S = 1024, W = 240, k = S / W, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d');
  const X = (v) => (v + W / 2) * k;
  x.fillStyle = '#4f9b3b'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) { x.fillStyle = R() < 0.5 ? 'rgba(30,77,43,.18)' : 'rgba(150,200,90,.14)'; x.fillRect(R() * S, R() * S, 2 + R() * 3, 2 + R() * 3); }
  // cart path under loop 1
  const c1 = new THREE.CatmullRomCurve3(LOOPS[0].pts.map(([a, b]) => new THREE.Vector3(a, 0, b)), true);
  x.strokeStyle = '#d3cab4'; x.lineWidth = 3.2 * k; x.lineJoin = 'round'; x.beginPath();
  c1.getSpacedPoints(160).forEach((p, i) => (i ? x.lineTo(X(p.x), X(p.z)) : x.moveTo(X(p.x), X(p.z)))); x.stroke();
  // fairway with mowing stripes
  x.save(); x.lineCap = 'round'; x.strokeStyle = '#6cbd4b'; x.lineWidth = FAIR.w * 2 * k;
  x.beginPath(); x.moveTo(X(FAIR.ax), X(FAIR.az)); x.lineTo(X(FAIR.bx), X(FAIR.bz)); x.stroke();
  x.globalCompositeOperation = 'source-atop';
  for (let z = -120; z < 120; z += 12) { x.fillStyle = 'rgba(255,255,220,.09)'; x.fillRect(0, X(z), S, 6 * k); }
  x.restore();
  // greens with fringe and rings
  for (const g of GREENS) {
    x.fillStyle = '#5fb046'; x.beginPath(); x.arc(X(g.x), X(g.z), (g.r + 2.2) * k, 0, 7); x.fill();
    x.fillStyle = '#86d466'; x.beginPath(); x.arc(X(g.x), X(g.z), g.r * k, 0, 7); x.fill();
    for (let r = g.r - 2; r > 1; r -= 3) { x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 1.4 * k; x.beginPath(); x.arc(X(g.x), X(g.z), r * k, 0, 7); x.stroke(); }
  }
  // tee box
  x.fillStyle = '#79c95a'; x.fillRect(X(-5), X(73), 10 * k, 7 * k);
  // bunkers
  for (const b of BUNKERS) {
    x.fillStyle = '#c9b781'; x.beginPath(); x.arc(X(b.x), X(b.z), (b.r + 0.5) * k, 0, 7); x.fill();
    x.fillStyle = '#ecdcaa'; x.beginPath(); x.arc(X(b.x), X(b.z), b.r * k, 0, 7); x.fill();
  }
  // pond shore
  x.fillStyle = '#6b7f3a'; x.beginPath(); x.ellipse(X(POND.x), X(POND.z), (POND.rx + 2.2) * k, (POND.rz + 2.2) * k, 0, 0, 7); x.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, W), new THREE.MeshLambertMaterial({ map: tex }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const outer = new THREE.Mesh(new THREE.CircleGeometry(700, 40), new THREE.MeshLambertMaterial({ color: 0x4c9339 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; scene.add(outer);
}

// ---------- water, cattails, lily pads ----------
const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshPhongMaterial({ color: 0x3a8fc6, shininess: 90, specular: 0x9fdcff, transparent: true, opacity: 0.93 }));
water.scale.set(POND.rx, POND.rz, 1); water.rotation.x = -Math.PI / 2; water.position.set(POND.x, 0.03, POND.z); water.receiveShadow = true; scene.add(water);
{
  const parts = [];
  for (let i = 0; i < 46; i++) {
    const a = R() * Math.PI * 2, m = 0.92 + R() * 0.16, x = POND.x + Math.cos(a) * POND.rx * m, z = POND.z + Math.sin(a) * POND.rz * m;
    if (z > POND.z + 6 && Math.abs(x - POND.x) < 8) continue; // keep a gap facing the tee
    const h = 1 + R() * 0.8;
    parts.push(P(CYL, 0x5f8a3a, x, h / 2, z, 0, 0, (R() - 0.5) * 0.2, 0.025, h, 0.025), P(CYL, 0x6b4325, x, h - 0.1, z, 0, 0, 0, 0.06, 0.32, 0.06));
    if (R() < 0.6) parts.push(P(CONE, 0x6fa046, x + 0.2, 0.35, z, 0, 0, 0.3, 0.05, 0.7, 0.05));
  }
  for (let i = 0; i < 16; i++) {
    const a = R() * Math.PI * 2, m = 0.35 + R() * 0.5, x = POND.x + Math.cos(a) * POND.rx * m, z = POND.z + Math.sin(a) * POND.rz * m;
    parts.push(P(CIRC, 0x4f9a3a, x, 0.045, z, -Math.PI / 2, 0, 0, 0.35 + R() * 0.3));
    if (R() < 0.3) parts.push(P(SPH, 0xf6d5e6, x + 0.1, 0.1, z, 0, 0, 0, 0.09, 0.06, 0.09));
  }
  scene.add(mesh(parts, false));
}

// ---------- static scenery: flags, spigots, ball washer, benches, tee markers, flowers ----------
const flags = [];
const drips = [];
{
  const parts = [];
  for (const g of GREENS) {
    const [fx, fz] = g.flag;
    parts.push(P(CYL, 0xffffff, fx, 1.5, fz, 0, 0, 0, 0.035, 3, 0.035), P(CIRC, 0x1a1a1a, fx, 0.02, fz, -Math.PI / 2, 0, 0, 0.18));
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7, 8, 1), new THREE.MeshLambertMaterial({ color: g.cloth, side: THREE.DoubleSide }));
    cloth.position.set(fx + 0.57, 2.62, fz); cloth.castShadow = true; scene.add(cloth);
    flags.push({ cloth, base: cloth.geometry.attributes.position.array.slice() });
  }
  // Water spigots: stone post, brass bib, red wheel handle, coiled hose, bucket catching a drip.
  for (const s of SPIGOTS) {
    const sp = [
      P(CYL, 0xbab4a6, 0, 0.05, 0, 0, 0, 0, 0.62, 0.1, 0.62),
      P(BOX, 0x9e978c, 0, 0.56, 0, 0, 0, 0, 0.28, 0.92, 0.28), P(BOX, 0x857e74, 0, 1.04, 0, 0, 0, 0, 0.34, 0.07, 0.34),
      P(CYL, 0xc9a227, 0.22, 0.8, 0, 0, 0, Math.PI / 2, 0.04, 0.2, 0.04), P(CYL, 0xc9a227, 0.32, 0.74, 0, 0, 0, 0, 0.034, 0.14, 0.034),
      P(CYL, 0xb08a1c, 0.22, 0.88, 0, 0, 0, 0, 0.016, 0.1, 0.016),
      P(new THREE.TorusGeometry(1, 0.22, 6, 14), 0xc0392b, 0.22, 0.94, 0, Math.PI / 2, 0, 0, 0.075),
      P(new THREE.TorusGeometry(1, 0.16, 6, 18), 0x2f8f3a, 0, 0.6, -0.17, 0, 0, 0, 0.24), P(new THREE.TorusGeometry(1, 0.16, 6, 18), 0x37a043, 0.04, 0.57, -0.21, 0, 0, 0.3, 0.22),
      P(new THREE.CylinderGeometry(0.2, 0.16, 0.3, 14, 1, true), 0x9aa3a8, 0.34, 0.25, 0), P(CIRC, 0x8a9297, 0.34, 0.11, 0, -Math.PI / 2, 0, 0, 0.16),
      P(CIRC, 0x4aa3d8, 0.34, 0.34, 0, -Math.PI / 2, 0, 0, 0.18), P(CIRC, 0x3d6f8a, 0.75, 0.012, 0.2, -Math.PI / 2, 0, 0, 0.42, 0.3, 1),
    ];
    const m = mesh(sp); m.position.set(s.x, 0, s.z); m.rotation.y = s.ry; scene.add(m);
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshPhongMaterial({ color: 0x9fdcff, shininess: 120 }));
    const lx = Math.cos(-s.ry) * 0.32, lz = Math.sin(-s.ry) * 0.32; // local (0.32,0,0) rotated by ry
    drop.position.set(s.x + lx, 0.66, s.z + lz); scene.add(drop);
    drips.push({ drop, x: s.x + lx, z: s.z + lz, t: R() });
  }
  // ball washer, benches, trash can by the tee and the practice green
  const washer = (x, z) => parts.push(P(CYL, 0x2d6b3a, x, 0.55, z, 0, 0, 0, 0.05, 1.1, 0.05), P(BOX, 0x2f7be0, x, 1.15, z, 0, 0, 0, 0.24, 0.3, 0.16), P(BOX, 0xdedede, x, 1.33, z, 0, 0, 0, 0.04, 0.1, 0.04), P(BOX, 0xffffff, x, 0.86, z + 0.07, 0, 0, 0, 0.13, 0.32, 0.02));
  const bench = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); const L = (a, b, y, sx, sy, sz, col = 0x9a6b3f) => parts.push(P(BOX, col, x + a * c - b * s, y, z + a * s + b * c, 0, -ry, 0, sx, sy, sz)); L(-0.8, 0, 0.22, 0.08, 0.44, 0.45, 0x3a3a3a); L(0.8, 0, 0.22, 0.08, 0.44, 0.45, 0x3a3a3a); L(0, -0.1, 0.47, 1.9, 0.06, 0.18); L(0, 0.1, 0.47, 1.9, 0.06, 0.18); L(0, 0.24, 0.75, 1.9, 0.16, 0.05); L(0, 0.24, 0.95, 1.9, 0.16, 0.05); };
  washer(-6, 79); washer(-50, 52);
  bench(7, 86, 0); bench(-63, 56, 0.6);
  parts.push(P(CYL, 0x2d6b3a, -8, 0.45, 82, 0, 0, 0, 0.3, 0.9, 0.3), P(CYL, 0x1f4a29, -8, 0.92, 82, 0, 0, 0, 0.32, 0.05, 0.32));
  parts.push(P(SPH, 0x2f7be0, -4, 0.2, 74, 0, 0, 0, 0.2), P(SPH, 0x2f7be0, 4, 0.2, 74, 0, 0, 0, 0.2));
  // yardage posts along the fairway edge
  for (const [x, z, col] of [[-17, 20, 0xffffff], [-15, -10, 0xd9412b], [-13, -35, 0xf6c343]]) parts.push(P(CYL, col, x, 0.5, z, 0, 0, 0, 0.08, 1, 0.08));
  // flower beds round the tee sign and the spigots
  const flower = [0xf28c28, 0xf6c343, 0xffffff, 0xe86fa0, 0xc84b31];
  const bed = (cx, cz, n, rad) => { parts.push(P(CIRC, 0x6b4a2b, cx, 0.02, cz, -Math.PI / 2, 0, 0, rad)); for (let i = 0; i < n; i++) { const a = R() * 7, d = Math.sqrt(R()) * rad * 0.9, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; parts.push(P(CYL, 0x3f8a3a, x, 0.15, z, 0, 0, 0, 0.015, 0.3, 0.015), P(SPH, flower[(R() * flower.length) | 0], x, 0.32, z, 0, 0, 0, 0.09, 0.07, 0.09)); } };
  bed(-10, 77, 26, 1.8); bed(10, 78, 22, 1.5); for (const s of SPIGOTS) bed(s.x - 1.2, s.z + 1.2, 10, 0.8);
  scene.add(mesh(parts));
}

// ---------- trees, tufts, hills, clouds ----------
{
  const pine = merge([P(CYL, 0x6b4a2b, 0, 0.8, 0, 0, 0, 0, 0.18, 1.6, 0.18), P(CONE, 0x2f6e3a, 0, 2.4, 0, 0, 0, 0, 1.6, 2.3, 1.6), P(CONE, 0x377d43, 0, 3.6, 0, 0, 0, 0, 1.2, 2, 1.2), P(CONE, 0x418c4b, 0, 4.7, 0, 0, 0, 0, 0.78, 1.6, 0.78)]);
  const oak = merge([P(CYL, 0x70502f, 0, 1.1, 0, 0, 0, 0, 0.24, 2.2, 0.24), P(SPH, 0x4f9a3f, 0, 3.2, 0, 0, 0, 0, 1.8, 1.45, 1.8), P(SPH, 0x5aa847, 0.9, 3.6, 0.4, 0, 0, 0, 1.15, 1, 1.15), P(SPH, 0x468f38, -0.8, 3.5, -0.3, 0, 0, 0, 1.25, 1.05, 1.25)]);
  const spots = [];
  for (let i = 0; i < 110; i++) { const a = R() * Math.PI * 2, d = 98 + R() * 26; spots.push([Math.cos(a) * d, Math.sin(a) * d]); }
  for (let tries = 0, n = 0; tries < 900 && n < 26; tries++) {
    const x = (R() - 0.5) * 180, z = (R() - 0.5) * 180;
    if (Math.hypot(x, z) > 92 || onFairway(x, z) || onGreen(x, z, 8) || inPond(x, z, 6) || inBunker(x, z, 5)) continue;
    if (LOOP_SAMPLES.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
    if (Math.hypot(x, z - 76) < 22) continue;
    spots.push([x, z]); n++;
  }
  const pines = spots.filter((_, i) => i % 3 !== 0), oaks = spots.filter((_, i) => i % 3 === 0);
  for (const [geo, list] of [[pine, pines], [oak, oaks]]) {
    const im = new THREE.InstancedMesh(geo, MAT, list.length);
    list.forEach(([x, z], i) => { const s = 0.85 + R() * 0.6; _m.compose(_p.set(x, 0, z), _q.setFromEuler(_e.set(0, R() * 7, 0)), _s.set(s, s * (0.9 + R() * 0.3), s)); im.setMatrixAt(i, _m); });
    im.castShadow = true; scene.add(im);
  }
  const tuft = new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 0.4, 4), new THREE.MeshLambertMaterial({ color: 0xffffff }), 520);
  const tc = new THREE.Color();
  for (let i = 0; i < 520; i++) {
    let x, z; do { x = (R() - 0.5) * 200; z = (R() - 0.5) * 200; } while (onFairway(x, z) || onGreen(x, z, 2) || inPond(x, z, 1) || inBunker(x, z, 1));
    const s = 0.7 + R() * 0.8; _m.compose(_p.set(x, 0.18 * s, z), _q.setFromEuler(_e.set((R() - 0.5) * 0.4, 0, (R() - 0.5) * 0.4)), _s.set(s, s, s)); tuft.setMatrixAt(i, _m);
    tuft.setColorAt(i, tc.setHSL(0.27 + R() * 0.06, 0.45, 0.28 + R() * 0.12));
  }
  scene.add(tuft);
  const hills = [];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + R() * 0.3, d = 190 + R() * 60; hills.push(P(SPH, i % 2 ? 0x5d9a48 : 0x4f8a40, Math.cos(a) * d, -8, Math.sin(a) * d, 0, 0, 0, 55 + R() * 40, 24 + R() * 18, 55 + R() * 40)); }
  scene.add(mesh(hills, false));
}
const clouds = [];
{
  const cmat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa8b0, vertexColors: true });
  for (let i = 0; i < 8; i++) {
    const parts = []; for (let j = 0; j < 5; j++) parts.push(P(SPH, 0xffffff, (j - 2) * 4 + R() * 2, R() * 2, R() * 3, 0, 0, 0, 4 + R() * 3, 2.5 + R() * 1.5, 3.5 + R() * 2));
    const m = mesh(parts, false, cmat); const a = R() * 7, d = 80 + R() * 120; m.position.set(Math.cos(a) * d, 55 + R() * 20, Math.sin(a) * d); scene.add(m); clouds.push(m);
  }
}

// ---------- carts ----------
// The lab's cart body. The player's carries a mount on the roof for the Blender rigs; the bots'
// roofs are bare, so the only turret on screen is the one being judged.
function makeCart(color, rider, withMount) {
  const group = new THREE.Group();
  const parts = [
    P(BOX, color, 0, 0.62, 0, 0, 0, 0, 2.5, 0.5, 1.35), P(BOX, color, 1.02, 0.95, 0, 0, 0, -0.35, 0.55, 0.35, 1.3),
    P(BOX, 0xf3efe4, -0.15, 1.0, 0, 0, 0, 0, 0.9, 0.18, 1.25), P(BOX, 0xf3efe4, -0.6, 1.35, 0, 0, 0, 0.12, 0.15, 0.6, 1.25),
    P(BOX, 0xffffff, 0, 2.08, 0, 0, 0, 0, 2.0, 0.08, 1.45),
    P(CYL, 0xdcdcdc, 0.78, 1.5, 0.62, 0, 0, 0, 0.035, 1.18, 0.035), P(CYL, 0xdcdcdc, 0.78, 1.5, -0.62, 0, 0, 0, 0.035, 1.18, 0.035),
    P(CYL, 0xdcdcdc, -0.82, 1.5, 0.62, 0, 0, 0, 0.035, 1.18, 0.035), P(CYL, 0xdcdcdc, -0.82, 1.5, -0.62, 0, 0, 0, 0.035, 1.18, 0.035),
    P(BOX, 0x2a2a2a, 1.3, 0.45, 0, 0, 0, 0, 0.12, 0.2, 1.4), P(BOX, 0x2a2a2a, -1.3, 0.45, 0, 0, 0, 0, 0.12, 0.2, 1.4),
    P(SPH, 0xfff6c0, 1.29, 0.82, 0.45, 0, 0, 0, 0.08), P(SPH, 0xfff6c0, 1.29, 0.82, -0.45, 0, 0, 0, 0.08),
    P(CYL, 0x2e4a78, -1.2, 1.25, 0.35, 0, 0, -0.3, 0.18, 0.95, 0.18), P(CYL, 0x222222, -1.32, 1.75, 0.35, 0, 0, -0.3, 0.05, 0.3, 0.05),
  ];
  for (const [x, z] of [[0.85, 0.68], [0.85, -0.68], [-0.85, 0.68], [-0.85, -0.68]]) parts.push(P(CYL, 0x1d1d1d, x, 0.32, z, Math.PI / 2, 0, 0, 0.32, 0.24, 0.32), P(CYL, 0xcfcfcf, x, 0.32, z * 1.19, Math.PI / 2, 0, 0, 0.14, 0.02, 0.14));
  if (rider) parts.push(P(BOX, 0xfff4dc, -0.2, 1.42, 0.3, 0, 0, 0, 0.34, 0.6, 0.4), P(SPH, 0xe8b48a, -0.15, 1.86, 0.3, 0, 0, 0, 0.17), P(SPH, color, -0.15, 1.97, 0.3, 0, 0, 0, 0.19, 0.08, 0.19));
  const mat = MAT.clone(); mat.emissive = new THREE.Color(0);
  const body = mesh(parts, true, mat); group.add(body);
  let mount = null, wrap = null;
  if (withMount) {
    // Rig space is the game's Three space: +Z along the aim. The lab's carts face +X, so the
    // rigs sit in a wrapper turned a quarter turn about Y.
    mount = new THREE.Group(); mount.position.set(PIVOT_F, ROOF_Y, 0); group.add(mount);
    wrap = new THREE.Group(); wrap.rotation.y = Math.PI / 2; mount.add(wrap);
  }
  scene.add(group);
  return { group, mount, wrap, mat };
}
function placeCart(m, x, z, heading, turretRel) {
  m.group.position.set(x, 0, z); m.group.rotation.y = -heading; if (m.mount) m.mount.rotation.y = -turretRel;
}

// ---------- gophers ----------
const GOPHER_GEO = {};
for (const gold of [false, true]) {
  const B = gold ? 0xf2c032 : 0x9a6233, BD = gold ? 0xc98d12 : 0x6e4220, C = gold ? 0xfff0a8 : 0xf3dfb8;
  GOPHER_GEO[gold] = merge([
    P(SPH, B, 0, 0.55, 0, 0, 0, 0, 0.42, 0.56, 0.4), P(SPH, C, 0.2, 0.5, 0, 0, 0, 0, 0.22, 0.4, 0.3),
    P(SPH, B, 0.06, 1.1, 0, 0, 0, 0, 0.34), P(SPH, C, 0.32, 1.03, 0, 0, 0, 0, 0.17, 0.14, 0.2),
    P(SPH, 0xe88a8a, 0.48, 1.08, 0, 0, 0, 0, 0.06), P(BOX, 0xffffff, 0.43, 0.9, 0, 0, 0, 0, 0.04, 0.1, 0.1),
    P(SPH, 0x161616, 0.33, 1.2, 0.13, 0, 0, 0, 0.055), P(SPH, 0x161616, 0.33, 1.2, -0.13, 0, 0, 0, 0.055),
    P(SPH, 0xffffff, 0.37, 1.22, 0.14, 0, 0, 0, 0.018), P(SPH, 0xffffff, 0.37, 1.22, -0.12, 0, 0, 0, 0.018),
    P(SPH, BD, -0.02, 1.4, 0.22, 0, 0, 0, 0.05, 0.1, 0.1), P(SPH, BD, -0.02, 1.4, -0.22, 0, 0, 0, 0.05, 0.1, 0.1),
    P(SPH, BD, 0.3, 0.72, 0.26, 0, 0, 0, 0.08), P(SPH, BD, 0.3, 0.72, -0.26, 0, 0, 0, 0.08),
    P(SPH, BD, 0.18, 0.06, 0.18, 0, 0, 0, 0.12, 0.06, 0.1), P(SPH, BD, 0.18, 0.06, -0.18, 0, 0, 0, 0.12, 0.06, 0.1),
  ]);
}
const GOPHER_SCALE = 0.85;
function makeGopherMeshes() {
  const n = new THREE.Mesh(GOPHER_GEO[false], MAT), g = new THREE.Mesh(GOPHER_GEO[true], MAT);
  for (const m of [n, g]) { m.castShadow = true; m.visible = false; m.scale.setScalar(GOPHER_SCALE); scene.add(m); }
  return { n, g };
}
const burrows = [];
{
  const parts = [];
  for (let tries = 0; tries < 4000 && burrows.length < 18; tries++) {
    const x = (R() - 0.5) * 150, z = (R() - 0.5) * 160;
    if (inPond(x, z, 4) || inBunker(x, z, 2) || Math.hypot(x, z - 74) < 16 || Math.hypot(x, z) > 80) continue;
    if (burrows.some((b) => Math.hypot(b.x - x, b.z - z) < 12)) continue;
    burrows.push({ x, z, state: 0, t: 0, up: 0, golden: false, look: R() * 7, rest: R() * 2, mesh: makeGopherMeshes(), tgt: null });
    parts.push(P(SPH, 0x7a5532, x, 0, z, 0, 0, 0, 0.95, 0.32, 0.95), P(CIRC, 0x24170c, x, 0.3, z, -Math.PI / 2, 0, 0, 0.42));
    for (let i = 0; i < 4; i++) parts.push(P(SPH, 0x8a6440, x + (R() - 0.5) * 2, 0.02, z + (R() - 0.5) * 2, 0, 0, 0, 0.18, 0.08, 0.16));
  }
  const m = mesh(parts, false); m.receiveShadow = true; scene.add(m);
}
const runners = Array.from({ length: 3 }, () => ({ active: false, wait: 1 + R() * 3, x: 0, z: 0, ax: 0, az: 0, bx: 0, bz: 0, speed: 0, s: 0, len: 0, golden: false, bonk: 0, mesh: makeGopherMeshes(), tgt: null, dust: 0 }));

// ---------- ducks ----------
function duckGeo(kind) {
  if (kind === 'drake') return merge([
    P(SPH, 0xd9d4c8, 0, 0.16, 0, 0, 0, 0, 0.42, 0.2, 0.24), P(SPH, 0x6b3a26, 0.22, 0.21, 0, 0, 0, 0, 0.2, 0.17, 0.2), P(SPH, 0x9a8f80, -0.05, 0.27, 0, 0, 0, 0, 0.3, 0.09, 0.2),
    P(SPH, 0x2b2b2b, -0.38, 0.25, 0, 0, 0, 0.5, 0.12, 0.06, 0.1), P(SPH, 0x1d6b3a, 0.3, 0.37, 0, 0, 0, 0, 0.09, 0.13, 0.09), P(SPH, 0x1d6b3a, 0.34, 0.49, 0, 0, 0, 0, 0.12, 0.11, 0.1),
    P(CYL, 0xffffff, 0.3, 0.31, 0, 0, 0, 0, 0.095, 0.025, 0.095), P(BOX, 0xe7b52c, 0.47, 0.47, 0, 0, 0, -0.1, 0.15, 0.04, 0.08),
    P(SPH, 0x111111, 0.4, 0.52, 0.08, 0, 0, 0, 0.02), P(SPH, 0x111111, 0.4, 0.52, -0.08, 0, 0, 0, 0.02)]);
  if (kind === 'hen') return merge([
    P(SPH, 0x8a6a45, 0, 0.16, 0, 0, 0, 0, 0.4, 0.19, 0.23), P(SPH, 0x7a5a38, 0.2, 0.2, 0, 0, 0, 0, 0.19, 0.16, 0.19), P(SPH, 0x6f5536, -0.05, 0.26, 0, 0, 0, 0, 0.28, 0.09, 0.19),
    P(SPH, 0x5c4630, -0.36, 0.23, 0, 0, 0, 0.4, 0.11, 0.05, 0.09), P(SPH, 0x8a6a45, 0.29, 0.36, 0, 0, 0, 0, 0.085, 0.12, 0.085), P(SPH, 0x93714a, 0.33, 0.47, 0, 0, 0, 0, 0.115, 0.1, 0.095),
    P(BOX, 0xd28a2c, 0.45, 0.45, 0, 0, 0, -0.1, 0.14, 0.04, 0.075), P(SPH, 0x111111, 0.39, 0.5, 0.075, 0, 0, 0, 0.02), P(SPH, 0x111111, 0.39, 0.5, -0.075, 0, 0, 0, 0.02)]);
  return merge([P(SPH, 0xf3d34a, 0, 0.16, 0, 0, 0, 0, 0.36, 0.22, 0.26), P(SPH, 0xf6dc62, 0.3, 0.4, 0, 0, 0, 0, 0.18), P(BOX, 0xe8962c, 0.48, 0.38, 0, 0, 0, 0, 0.12, 0.05, 0.1), P(SPH, 0x111111, 0.42, 0.45, 0.1, 0, 0, 0, 0.03), P(SPH, 0x111111, 0.42, 0.45, -0.1, 0, 0, 0, 0.03), P(SPH, 0xe8c23e, -0.3, 0.24, 0, 0, 0, 0.5, 0.1, 0.06, 0.08)]);
}
const ducks = [];
{
  const geo = { drake: duckGeo('drake'), hen: duckGeo('hen'), chick: duckGeo('chick') };
  const wingGeo = { drake: merge([P(SPH, 0x9a8f80, 0, 0, 0, 0, 0, 0, 0.24, 0.04, 0.13), P(SPH, 0x3b5fa8, -0.08, 0.01, 0, 0, 0, 0, 0.08, 0.03, 0.08)]), hen: merge([P(SPH, 0x6f5536, 0, 0, 0, 0, 0, 0, 0.23, 0.04, 0.12), P(SPH, 0x3b5fa8, -0.08, 0.01, 0, 0, 0, 0, 0.08, 0.03, 0.08)]) };
  const add = (kind, scale, x, z, leader) => {
    const g = new THREE.Group(); const body = new THREE.Mesh(geo[kind], MAT); body.castShadow = true; g.add(body);
    const wings = [];
    if (kind !== 'chick') for (const side of [1, -1]) { const w = new THREE.Mesh(wingGeo[kind], MAT); w.position.set(-0.04, 0.27, 0.19 * side); g.add(w); wings.push({ w, side }); }
    g.scale.setScalar(scale); scene.add(g);
    const d = { g, wings, kind, x, z, h: R() * 7, speed: 0.6, tx: x, tz: z, leader, panic: 0, phase: R() * 7, ripple: R(), quack: 6 + R() * 10 };
    ducks.push(d); return d;
  };
  const hen = add('hen', 1.25, POND.x + 3, POND.z + 2, null);
  let prev = hen;
  for (let i = 0; i < 4; i++) prev = add('chick', 0.95, POND.x + 3 - (i + 1) * 0.8, POND.z + 2, prev);
  add('drake', 1.3, POND.x - 6, POND.z - 3, null);
  add('drake', 1.25, POND.x + 9, POND.z - 4, null);
  add('hen', 1.2, POND.x - 10, POND.z + 3, null);
}

// ---------- the Blender rigs: primitive graphs -> Three meshes ----------
const SLOT_MATS = {};
function slotMat(name, spec) {
  if (SLOT_MATS[name]) return SLOT_MATS[name];
  const m = spec.metalness >= 0.5
    ? new THREE.MeshPhongMaterial({ color: spec.color, shininess: 70, specular: 0x777777 })
    : new THREE.MeshLambertMaterial({ color: spec.color });
  SLOT_MATS[name] = m; return m;
}
// RoundedBoxGeometry with one chamfer strip, the game's rbox: a 3x3x3-segment box whose outer
// vertices are pushed out from an inner box along their own corner normal.
function roundedBox(w, h, d, r) {
  const seg = 3, g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), pos = g.attributes.position, nor = g.attributes.normal;
  const ins = [w / 2 - r, h / 2 - r, d / 2 - r], o = new THREE.Vector3(), q = [0, 0, 0], dir = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const a = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k++) {
      const idx = Math.round((a[k] + 0.5) * seg);
      if (idx === 0) { q[k] = -ins[k]; dir[k] = -1; } else if (idx === seg) { q[k] = ins[k]; dir[k] = 1; } else { q[k] = idx === 1 ? -ins[k] : ins[k]; dir[k] = 0; }
    }
    o.set(dir[0], dir[1], dir[2]).normalize();
    pos.setXYZ(i, q[0] + o.x * r, q[1] + o.y * r, q[2] + o.z * r); nor.setXYZ(i, o.x, o.y, o.z);
  }
  return g;
}
function geomFor(kind, p) {
  switch (kind) {
    case 'box': return new THREE.BoxGeometry(p[0], p[1], p[2]);
    case 'rbox': return roundedBox(p[0], p[1], p[2], p[3]);
    case 'cylinder': return new THREE.CylinderGeometry(p[0], p[1], p[2], p[3] | 0);
    case 'cone': return new THREE.ConeGeometry(p[0], p[1], p[2] | 0);
    case 'sphere': return new THREE.SphereGeometry(p[0], p[1] | 0, p[2] | 0);
    case 'torus': return new THREE.TorusGeometry(p[0], p[1], p[2] | 0, p[3] | 0);
    default: return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  }
}
function buildGraph(graph) {
  const nodes = {};
  const mk = (n) => {
    const m = new THREE.Mesh(geomFor(n.kind, n.params), slotMat(n.slot, graph.slots[n.slot]));
    m.name = n.name; m.position.fromArray(n.position); m.rotation.set(n.rotation[0], n.rotation[1], n.rotation[2]); m.scale.fromArray(n.scale);
    m.castShadow = true; nodes[n.name] = m;
    if (n.children) for (const c of n.children) m.add(mk(c));
    return m;
  };
  return { root: mk(graph.root), nodes };
}

// ---------- pools: balls, particles, ripples, popups ----------
const ballGeo = new THREE.SphereGeometry(BALL_R, 12, 9);
const ballMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x3a3a3a }), pureMat = new THREE.MeshLambertMaterial({ color: 0xfff1b8, emissive: 0x8a6a10 });
const balls = Array.from({ length: 40 }, () => { const m = new THREE.Mesh(ballGeo, ballMat); m.visible = false; m.castShadow = true; scene.add(m); return { m, state: 0, s: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 1, roll: false, bite: false, phase: 1 }, club: 'iron', dmg: 1, pure: false, life: 0, scored: false, near: false, t: 0, home: null, shapeA: 0 }; });
const PART_N = 300;
const fxMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), PART_N);
fxMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); fxMesh.frustumCulled = false; scene.add(fxMesh);
const P_ = Array.from({ length: PART_N }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0.1, g: 9.8 }));
const _c = new THREE.Color();
for (let i = 0; i < PART_N; i++) { _m.makeScale(0, 0, 0); fxMesh.setMatrixAt(i, _m); fxMesh.setColorAt(i, _c.set(0xffffff)); }
let partNext = 0;
function burst(x, y, z, color, n, speed, size, up = 1, g = 9.8, life = 0.7, dirx = 0, dirz = 0) {
  for (let i = 0; i < n; i++) {
    const p = P_[partNext]; fxMesh.setColorAt(partNext, _c.set(color).offsetHSL(0, 0, (R() - 0.5) * 0.1)); partNext = (partNext + 1) % PART_N;
    const a = R() * Math.PI * 2, s = speed * (0.4 + R() * 0.6);
    Object.assign(p, { life: life * (0.6 + R() * 0.6), x, y, z, vx: Math.cos(a) * s + dirx, vz: Math.sin(a) * s + dirz, vy: up * speed * (0.5 + R()), s: size * (0.6 + R() * 0.8), g });
    p.max = p.life;
  }
  fxMesh.instanceColor.needsUpdate = true;
}
const ripples = Array.from({ length: 28 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 28), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return { m, life: 0, max: 1, size: 1 }; });
let rippleNext = 0;
function ripple(x, z, size, life = 1.6, y = 0.05) { const r = ripples[rippleNext]; rippleNext = (rippleNext + 1) % ripples.length; r.m.position.set(x, y, z); r.life = r.max = life; r.size = size; r.m.visible = true; }

// ---------- aim visuals ----------
const ARC_N = 70;
const arcMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
const arc = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 6, 4), arcMat, ARC_N); arc.instanceMatrix.setUsage(THREE.DynamicDrawUsage); arc.frustumCulled = false; scene.add(arc);
// The landing marker is a pin: a ring on the ground and a flagstick, scaled up with distance so a
// 90 m drive is still a thing you can see. The iron's divot circle is drawn true to size.
const aimRing = new THREE.Group(); scene.add(aimRing);
const ringScaled = new THREE.Group(); aimRing.add(ringScaled);
const ringOuter = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.25, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false })); ringOuter.rotation.x = -Math.PI / 2; ringScaled.add(ringOuter);
const ringDot = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), ringOuter.material); ringDot.rotation.x = -Math.PI / 2; ringScaled.add(ringDot);
const pinMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const pin = new THREE.Group(); ringScaled.add(pin);
{ const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.4, 6), new THREE.MeshBasicMaterial({ color: 0xfff4dc })); pole.position.y = 1.2; pin.add(pole);
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute([0, 2.4, 0, 0, 1.92, 0, 0.78, 2.16, 0], 3));
  const flag = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xf28c28, side: THREE.DoubleSide })); pin.add(flag); pin.userData.flag = flag; }
const splashRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false })); splashRing.rotation.x = -Math.PI / 2; aimRing.add(splashRing);
const leadRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.28, 40), new THREE.MeshBasicMaterial({ color: 0xf6c343, transparent: true, opacity: 0.95, depthWrite: false })); leadRing.rotation.x = -Math.PI / 2; leadRing.visible = false; scene.add(leadRing);
const leadDot = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: 0xf6c343 })); leadDot.visible = false; scene.add(leadDot);
const PATH_N = 8;
const pathDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 4), new THREE.MeshBasicMaterial({ color: 0xf6c343, transparent: true, opacity: 0.85 }), PATH_N); pathDots.frustumCulled = false; scene.add(pathDots);

// ---------- ball flight: one step function for real balls, previews and the solver tables ----------
// Iron and driver fly, land once, and are done: the iron bites (stops), the driver rolls out.
// The putter is struck low and keeps rolling, and a rolling putt still hurts above ROLL_LIVE.
function rollDecel(x, z) { return inBunker(x, z) ? 32 : onGreen(x, z) ? 6 : onFairway(x, z) ? 9 : 13; }
function advance(s) {
  if (s.phase === 1) {
    s.vy -= G * s.g * DT; s.vx *= DAMP; s.vy *= DAMP; s.vz *= DAMP;
    s.x += s.vx * DT; s.y += s.vy * DT; s.z += s.vz * DT;
    if (s.y > BALL_R) return 0;
    s.y = BALL_R;
    if (s.roll) { s.vy = Math.abs(s.vy) > 1.5 ? -s.vy * 0.3 : 0; s.vx *= 0.85; s.vz *= 0.85; s.phase = 2; }
    else if (s.bite) { s.vy = -s.vy * 0.18; s.vx *= 0.15; s.vz *= 0.15; s.phase = 3; }
    else { s.vy = -s.vy * 0.35; s.vx *= 0.62; s.vz *= 0.62; s.phase = 3; }
    return 1;
  }
  s.vy -= G * DT; s.x += s.vx * DT; s.y += s.vy * DT; s.z += s.vz * DT;
  if (s.y <= BALL_R) { s.y = BALL_R; s.vy = s.vy < -1.5 ? -s.vy * 0.3 : 0; }
  if (s.y <= BALL_R + 0.02) {
    const sp = Math.hypot(s.vx, s.vz);
    if (sp > 0) { const k = Math.max(0, sp - rollDecel(s.x, s.z) * DT) / sp; s.vx *= k; s.vz *= k; }
    if (s.phase === 2 && sp < ROLL_LIVE) s.phase = 3;
  }
  return 0;
}
// Where a shot leaves from, in the world: the teed ball for the swing, the muzzle for the cannon.
const org = { x: 0, y: 0, z: 0 };
function originFor(rigK, club, yaw, px, pz, heading, out) {
  const cx = px + Math.cos(heading) * PIVOT_F, cz = pz + Math.sin(heading) * PIVOT_F;
  const ax = Math.cos(yaw), az = Math.sin(yaw), lx = Math.sin(yaw), lz = -Math.cos(yaw);
  if (rigK === 'swing') { out.x = cx + ax * TEE.z + lx * TEE.x; out.z = cz + az * TEE.z + lz * TEE.x; out.y = ROOF_Y + TEE.y; }
  else {
    const L = CLUBS[club].launch * D2R, m = MUZZLE[club];
    const y = CANNON_PIVOT_Y + m[1] * Math.cos(L) + m[2] * Math.sin(L), f = -m[1] * Math.sin(L) + m[2] * Math.cos(L);
    out.x = cx + ax * f; out.z = cz + az * f; out.y = ROOF_Y + y;
  }
  return out;
}
function setLaunch(s, club, v, yaw) {
  const c = CLUBS[club], L = c.launch * D2R;
  s.vx = Math.cos(yaw) * Math.cos(L) * v; s.vy = Math.sin(L) * v; s.vz = Math.sin(yaw) * Math.cos(L) * v;
  s.g = c.g; s.roll = !!c.roll; s.bite = club === 'iron'; s.phase = 1;
}
// Tables, per rig and club: landing distance and time for each speed (iron, driver), and time to
// each metre along the ground for the putter, which has one speed. Distances run from where the
// ball leaves (tee or muzzle), so a shot can be aimed from there at the ring.
const STEPS = 90, RMAX = 120;
const LAND = {}, PUTT = {};
{
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 1, roll: false, bite: false, phase: 1 };
  for (const rigK of ['swing', 'cannon']) {
    LAND[rigK] = {};
    for (const club of ['iron', 'driver']) {
      const c = CLUBS[club], d = new Float32Array(STEPS), t = new Float32Array(STEPS), v = new Float32Array(STEPS);
      for (let k = 0; k < STEPS; k++) {
        v[k] = lerp(c.vmin, c.vmax, k / (STEPS - 1)); originFor(rigK, club, 0, 0, 0, 0, org);
        Object.assign(s, org); s.x = 0; s.z = 0; setLaunch(s, club, v[k], 0);
        let i = 0; for (; i < 900; i++) if (advance(s)) break;
        d[k] = s.x; t[k] = (i + 1) * DT;
      }
      LAND[rigK][club] = { d, t, v };
    }
    const tt = new Float32Array(RMAX + 1).fill(NaN);
    originFor(rigK, 'putter', 0, 0, 0, 0, org); Object.assign(s, org); s.x = 0; s.z = 0; setLaunch(s, 'putter', CLUBS.putter.vmax, 0);
    let next = Math.ceil(s.x), live = 0;
    for (let i = 1; i < 900 && s.phase !== 3; i++) {
      const px = s.x; advance(s);
      while (next <= s.x && next <= RMAX) { tt[next] = (i - 1 + (next - px) / Math.max(1e-6, s.x - px)) * DT; next++; }
      if (s.phase !== 3) live = s.x;
    }
    PUTT[rigK] = { t: tt, live: Math.floor(live) };
  }
}
const shot = { v: 0, t: 0, d: 0 };
function shotFor(rigK, club, dist, out) {
  if (club === 'putter') { const P = PUTT[rigK], r = clamp(Math.round(dist), 1, P.live); out.v = CLUBS.putter.vmax; out.t = P.t[r] === P.t[r] ? P.t[r] : r / 20; out.d = r; return out; }
  const L = LAND[rigK][club]; const d = clamp(dist, L.d[0], L.d[STEPS - 1]);
  let k = 0; while (k < STEPS - 2 && L.d[k + 1] < d) k++;
  const f = clamp((d - L.d[k]) / Math.max(1e-6, L.d[k + 1] - L.d[k]), 0, 1);
  out.v = lerp(L.v[k], L.v[k + 1], f); out.t = lerp(L.t[k], L.t[k + 1], f); out.d = d; return out;
}
const rangeOf = (rigK, club) => club === 'putter' ? [6, PUTT[rigK].live] : [Math.max(CLUBS[club].min, Math.ceil(LAND[rigK][club].d[0])), Math.min(CLUBS[club].max, Math.floor(LAND[rigK][club].d[STEPS - 1]))];

// ---------- entities ----------
const player = { x: 0, z: 70, heading: -Math.PI / 2, speed: 0, off: 0, dist: 32, club: 'iron', mesh: makeCart(0x2f7be0, true, true), kick: 0, recoil: 0, spin: 0, gat: 0, needle: 0 };
const yawOf = () => player.heading + player.off;
const bots = LOOPS.map((l, i) => {
  const curve = new THREE.CatmullRomCurve3(l.pts.map(([a, b]) => new THREE.Vector3(a, 0, b)), true);
  return { name: l.name, curve, len: curve.getLength(), u: i * 0.31, speed: l.lo, target: l.hi, change: 1, lo: l.lo, hi: l.hi, x: 0, z: 0, heading: 0, flash: 0, inv: 0, wob: 0, mesh: makeCart(l.color, true, false), tgt: null, fore: 0 };
});
const targets = [];
function addTarget(kind, ref, hc, tol, radius) { const t = { kind, ref, hc, tol, radius, active: false, x: 0, z: 0, px: NaN, pz: NaN, vx: 0, vz: 0, w: 0, vh: NaN, left: Infinity, name: '' }; targets.push(t); ref.tgt = t; return t; }
bots.forEach((b) => addTarget('cart', b, 1.4, 1.3, HULL_R + BALL_R).name = b.name);
burrows.forEach((b) => addTarget('gopher', b, 0.6, 0.9, 1.2).name = 'Gopher');
runners.forEach((r) => addTarget('runner', r, 0.45, 0.8, 1.1).name = 'Runner');
// The rigs, on the player's roof. One is visible at a time.
const RIGS = {};
for (const k of ['swing', 'cannon']) { const g = buildGraph(window.TTT_RIGS[k]); player.mesh.wrap.add(g.root); RIGS[k] = g; }
const SW = RIGS.swing.nodes, CN = RIGS.cannon.nodes;
const TEE_Y = { ball: SW.sw_ball.position.y, tee: SW.sw_tee.position.y };

// ---------- settings: rig, handicap, caddie ----------
let rig = 'swing', hcp = coarseDefault(), caddie = false;
function coarseDefault() { return matchMedia('(pointer: coarse)').matches ? 'beginner' : 'bogey'; }
function setRig(k) { rig = k; RIGS.swing.root.visible = k === 'swing'; RIGS.cannon.root.visible = k === 'cannon'; resetAct(); syncSettings(); }
function setHcp(k) { hcp = k; lock = null; if (k === 'beginner') caddie = true; if (k === 'scratch') caddie = false; syncSettings(); }
function setCaddie(on) { caddie = on; syncSettings(); }
function setClub(k, quiet) {
  if (k === player.club) return; player.club = k;
  if (act.phase === 'charge' || act.phase === 'back' || act.phase === 'top') resetAct();
  const [lo, hi] = rangeOf(rig, k); if (!caddie) player.dist = clamp(player.dist, lo, hi);
  if (!quiet) sfx.tick();
  updateHud(true);
}

// ---------- input ----------
const keys = new Set(), pressed = new Set();
let device = coarse ? 'touch' : 'mouse';
let mouseFire = false, mouseCancel = false, mouseDX = 0, mouseDY = 0, mouseX = 0.5, mouseY = 0.5, mouseOver = false, lockedPtr = false, wheel = 0;
// A press that lifts before the next step still counts: firePending holds it for one step.
let firePending = false, touchFire = false, touchAimDX = 0, touchAimDY = 0, stick = null, aimTouch = null, swingTouch = null;
addEventListener('keydown', (e) => {
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; keys.add(e.code); pressed.add(e.code); setDevice('mouse'); if (e.code === 'Space') firePending = true;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseFire = false; touchFire = false; });
canvas.addEventListener('mousemove', (e) => { mouseOver = true; mouseX = e.clientX / innerWidth; mouseY = e.clientY / innerHeight; });
document.addEventListener('mousemove', (e) => { if (lockedPtr) { mouseDX += e.movementX; mouseDY += e.movementY; } });
canvas.addEventListener('mouseleave', () => (mouseOver = false));
canvas.addEventListener('mousedown', (e) => { if (state !== 'play') return; setDevice('mouse'); if (!lockedPtr) requestLock(); if (e.button === 0) mouseFire = firePending = true; if (e.button === 2) mouseCancel = true; });
document.addEventListener('mousedown', (e) => { if (lockedPtr && e.target !== canvas) { if (e.button === 0) mouseFire = firePending = true; if (e.button === 2) mouseCancel = true; } });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseFire = false; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); wheel += e.deltaY; setDevice('mouse'); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => { lockedPtr = document.pointerLockElement === canvas; });
function requestLock() { if (coarse) return; try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* sandboxed: the cursor aims instead */ } }
// Touch: the left side drives; the right side is an aim pad (sideways turns, up and down moves the
// ring). The SWING button does the same while held, so one thumb can aim and swing.
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  setDevice('touch'); e.preventDefault();
  if (state !== 'play') return;
  if (e.clientX < innerWidth * 0.4 && !stick) { stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 }; placeStick(); }
  else if (!aimTouch) aimTouch = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
});
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') return;
  if (stick && e.pointerId === stick.id) { stick.dx = clamp(e.clientX - stick.ox, -60, 60); stick.dy = clamp(e.clientY - stick.oy, -60, 60); placeStick(); }
  if (aimTouch && e.pointerId === aimTouch.id) { touchAimDX += e.clientX - aimTouch.x; touchAimDY += e.clientY - aimTouch.y; aimTouch.x = e.clientX; aimTouch.y = e.clientY; }
  if (swingTouch && e.pointerId === swingTouch.id) { touchAimDX += e.clientX - swingTouch.x; touchAimDY += e.clientY - swingTouch.y; swingTouch.x = e.clientX; swingTouch.y = e.clientY; }
});
const endTouch = (e) => {
  if (stick && e.pointerId === stick.id) { stick = null; placeStick(); }
  if (aimTouch && e.pointerId === aimTouch.id) {
    const moved = Math.hypot(e.clientX - aimTouch.sx, e.clientY - aimTouch.sy);
    if (hcp === 'beginner' && moved < 12 && performance.now() - aimTouch.t < 300) tapLock(e.clientX, e.clientY);
    aimTouch = null;
  }
};
addEventListener('pointerup', endTouch); addEventListener('pointercancel', endTouch);
const swingBtn = $('swing');
swingBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setDevice('touch'); sfx.init(); touchFire = firePending = true; swingTouch = { id: e.pointerId, x: e.clientX, y: e.clientY }; swingBtn.setPointerCapture(e.pointerId); });
const swingUp = () => { touchFire = false; swingTouch = null; };
swingBtn.addEventListener('pointerup', swingUp); swingBtn.addEventListener('pointercancel', swingUp);
swingBtn.addEventListener('pointermove', (e) => { if (swingTouch && e.pointerId === swingTouch.id) { touchAimDX += e.clientX - swingTouch.x; touchAimDY += e.clientY - swingTouch.y; swingTouch.x = e.clientX; swingTouch.y = e.clientY; } });
function placeStick() {
  const el = $('stick'), knob = $('knob');
  if (stick) { el.style.left = stick.ox - 60 + 'px'; el.style.top = stick.oy - 60 + 'px'; el.style.bottom = 'auto'; knob.style.transform = `translate(${stick.dx}px,${stick.dy}px)`; }
  else { el.style.left = ''; el.style.top = ''; el.style.bottom = ''; knob.style.transform = ''; }
}
let padPrev = [];
function pollPad(out) {
  let pads = []; try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch (_) { return; }
  const p = pads && Array.from(pads).find((g) => g && g.connected); if (!p) return;
  const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
  const b = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4));
  const ax = (i) => dz(p.axes[i] || 0);
  const any = Math.abs(ax(0)) + Math.abs(ax(1)) + Math.abs(ax(2)) + Math.abs(ax(3)) > 0 || p.buttons.some((x) => x.pressed);
  if (any) setDevice('pad');
  if (device !== 'pad') { padPrev = p.buttons.map((x) => x.pressed); return; }
  out.steer = Math.abs(ax(0)) > Math.abs(out.steer) ? ax(0) : out.steer;
  out.throttle = Math.abs(ax(1)) > Math.abs(out.throttle) ? -ax(1) : out.throttle;
  const a = ax(2); out.aim += Math.sign(a) * a * a * 3.0 * DT;
  out.dist += -ax(3) * 0.9 * DT; // a fraction of the club's range per second
  out.fire = out.fire || b(7) || b(0);
  out.cancel = out.cancel || b(6);
  const edge = (i) => b(i) && !padPrev[i];
  if (edge(5)) out.club = ORDER[(ORDER.indexOf(player.club) + 1) % 3];
  if (edge(4)) out.club = ORDER[(ORDER.indexOf(player.club) + 2) % 3];
  if (edge(3)) out.cycle = true;
  if (edge(2)) setCaddie(!caddie);
  if (edge(8)) setHcp(HCP[(HCP.indexOf(hcp) + 1) % 3]);
  if (edge(9) && state !== 'play') start();
  padPrev = p.buttons.map((x) => x.pressed);
}
function setDevice(d) {
  if (device === d) return; device = d;
  if (d === 'touch') APP.classList.add('touch'); else if (!coarse) APP.classList.remove('touch');
  updateDeviceLabel();
}
if (coarse) APP.classList.add('touch');
const ray = new THREE.Raycaster(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3(), _ndc = new THREE.Vector2();

// ---------- assist ----------
const sol = { ok: false, x: 0, z: 0, yaw: 0, range: 0, time: 0, club: 'iron' };
const tmpSol = { ok: false, x: 0, z: 0, yaw: 0, range: 0, time: 0, club: 'iron' };
let focus = null, lock = null, lockAge = 0, lockLost = 0, ready = false;
const pred = { x: 0, z: 0 };
// Where a target will be in `time` seconds if it keeps its speed and its rate of turn.
function predict(t, time) {
  const v = Math.hypot(t.vx, t.vz);
  if (Math.abs(t.w) < 0.03 || v < 1.5) { pred.x = t.x + t.vx * time; pred.z = t.z + t.vz * time; return pred; }
  const h = Math.atan2(t.vz, t.vx), r = v / t.w;
  pred.x = t.x + r * (Math.sin(h + t.w * time) - Math.sin(h)); pred.z = t.z - r * (Math.cos(h + t.w * time) - Math.cos(h));
  return pred;
}
// The caddie's pick, with 2 m of hysteresis at each boundary so it does not flicker.
function caddieClub(d, cur) {
  const a = CADDIE.putter + (cur === 'putter' ? 2 : -2), b = CADDIE.iron + (cur === 'driver' ? -2 : 2);
  return d < a ? 'putter' : d < b ? 'iron' : 'driver';
}
// Seconds until the ball would leave if a shot with `club` to `dist` started now (or, mid-swing,
// from here). The swing's wind-up is the Swing-O-Matic's price for looking like golf.
function latency(club, dist) {
  if (rig === 'cannon') return 0;
  const sw = SWING[club];
  if (act.phase === 'down') return Math.max(0, sw.down - act.t);
  if (act.phase === 'back') return Math.max(0, sw.back * act.len - act.t) + sw.down;
  if (act.phase === 'top') return sw.down;
  return sw.back * swingLen(club, dist) + sw.down;
}
// The lead: aim and distance that put the ball where target t will be, launching after the
// club's wind-up.
function solve(club, t, out) {
  out.ok = false;
  // The ring is placed from the pivot now; the ball leaves from where the cart will be after `lat`.
  const ch = Math.cos(player.heading), sh = Math.sin(player.heading);
  const px = player.x + ch * PIVOT_F, pz = player.z + sh * PIVOT_F;
  const [lo, hi] = rangeOf(rig, club);
  let ax = t.x, az = t.z, d = Math.hypot(ax - px, az - pz), lat = 0;
  for (let k = 0; k < 5; k++) {
    lat = latency(club, d); const lx = px + ch * player.speed * lat, lz = pz + sh * player.speed * lat;
    d = Math.hypot(ax - lx, az - lz); if (d < lo - 1.5 || d > hi + 1.5) return false;
    shotFor(rig, club, d, shot); predict(t, lat + shot.t); ax = pred.x; az = pred.z;
  }
  if (lat + shot.t + 0.05 > t.left) return false;
  out.ok = true; out.x = ax; out.z = az; out.yaw = Math.atan2(az - pz, ax - px); out.range = Math.hypot(ax - px, az - pz); out.time = shot.t + lat; out.club = club;
  return true;
}
// The lead with the club the caddie would hand you. The caddie reads the lead, not the cart: one
// racing away from 40 m will be out past iron range by the time a pitch gets there.
const tmpC = { ok: false, x: 0, z: 0, yaw: 0, range: 0, time: 0, club: 'iron' };
function caddieSolve(t, out) {
  if (!caddie) return solve(player.club, t, out);
  const first = caddieClub(Math.hypot(t.x - player.x, t.z - player.z), player.club);
  if (solve(first, t, out) && caddieClub(out.range, first) === first) return true;
  for (const club of ORDER) if (club !== first && solve(club, t, tmpC) && caddieClub(tmpC.range, club) === club) { Object.assign(out, tmpC); return true; }
  return solve(first, t, out);
}
function pickTarget(coneDeg, exclude) {
  let best = null, bestScore = Infinity;
  for (const t of targets) {
    if (!t.active || t === exclude) continue;
    const bearing = Math.atan2(t.z - player.z, t.x - player.x), off = Math.abs(wrap(bearing - yawOf()));
    if (off > (coneDeg + 10) * D2R) continue;
    if (!caddieSolve(t, tmpSol)) continue;
    const err = Math.abs(wrap(tmpSol.yaw - yawOf())); if (err > coneDeg * D2R) continue;
    const score = err + tmpSol.range * 0.003; if (score < bestScore) { bestScore = score; best = t; }
  }
  return best;
}
// Bogey: the target whose lead is closest to where the ring is.
function pickNearRing() {
  let best = null, bd = 9; const rx = ringX(), rz = ringZ();
  for (const t of targets) {
    if (!t.active) continue;
    const bearing = Math.atan2(t.z - player.z, t.x - player.x); if (Math.abs(wrap(bearing - yawOf())) > 45 * D2R) continue;
    if (!caddieSolve(t, tmpSol)) continue;
    const dd = Math.hypot(tmpSol.x - rx, tmpSol.z - rz); if (dd < bd) { bd = dd; best = t; }
  }
  return best;
}
function tapLock(cx, cy) {
  let best = null, bd = 80;
  for (const t of targets) { if (!t.active) continue; _p.set(t.x, t.hc, t.z).project(camera); if (_p.z > 1) continue; const d = Math.hypot((_p.x * 0.5 + 0.5) * innerWidth - cx, (-_p.y * 0.5 + 0.5) * innerHeight - cy); if (d < bd) { bd = d; best = t; } }
  if (best && caddieSolve(best, tmpSol)) { lock = best; lockAge = 0; sfx.lock(); }
  else if (best) popText('OUT OF RANGE', best.x, best.hc + 2, best.z, 'miss');
}
const ringX = () => player.x + Math.cos(player.heading) * PIVOT_F + Math.cos(yawOf()) * player.dist;
const ringZ = () => player.z + Math.sin(player.heading) * PIVOT_F + Math.sin(yawOf()) * player.dist;

// ---------- the shot: swing robot or cannon ----------
// The swing's length follows the distance, like a wedge player's clock: short shots stop at
// "9 o'clock", long ones go to the top.
function swingLen(club, dist) { if (club === 'putter') return 1; const [lo, hi] = rangeOf(rig, club); return 0.55 + 0.45 * clamp((dist - lo) / Math.max(1, hi - lo), 0, 1); }
const act = { phase: 'ready', t: 0, len: 1, auto: false, pure: false, reloadT: 0, from: [0, 0], since: 9, latch: false, lx: 0, lz: 0 };
let pose = [0, 0];
function resetAct() { act.phase = 'ready'; act.t = 0; act.auto = false; act.pure = false; act.latch = false; act.since = 9; player.needle = 0; }
let stats = { pures: 0, shotsBy: { putter: 0, iron: 0, driver: 0 }, cartBy: { putter: 0, iron: 0, driver: 0 }, divots: 0 };
let testFire = false, testDrive = null; // hooks for the automated checks

// ---------- round state ----------
let state = 'title', timeLeft = ROUND_S, score = 0, shots = 0, hits = 0, cartHits = 0, gophers = 0, simT = 0, popClock = 1;
function start() {
  state = 'play'; timeLeft = ROUND_S; score = shots = hits = cartHits = gophers = 0; stats.pures = 0; stats.divots = 0; for (const k of ORDER) { stats.shotsBy[k] = 0; stats.cartBy[k] = 0; }
  player.x = 0; player.z = 70; player.heading = -Math.PI / 2; player.speed = 0; player.off = 0; player.dist = 32; resetAct();
  for (const b of balls) { b.state = 0; b.m.visible = false; }
  lock = null; $('card').hidden = true; requestLock(); sfx.init(); updateHud(true);
}
function finish() {
  state = 'end'; mouseFire = touchFire = false; if (document.pointerLockElement) document.exitPointerLock();
  const acc = shots ? Math.round((hits / shots) * 100) : 0;
  const key = 'ttt-lab'; let rec = {}; try { rec = JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) { rec = {}; }
  rec[rig + '/' + hcp] = { score, acc, shots, pures: stats.pures };
  try { localStorage.setItem(key, JSON.stringify(rec)); } catch (_) { /* private window */ }
  showResults(acc, rec);
}

// ---------- the fixed step ----------
const intent = { throttle: 0, steer: 0, aim: 0, dist: 0, distAbs: NaN, fire: false, cancel: false, club: null, cycle: false };
let prevFire = false;
function gather() {
  const k = (c) => keys.has(c), it = intent;
  const [lo, hi] = caddie ? [6, 100] : rangeOf(rig, player.club), span = Math.max(1, hi - lo);
  it.throttle = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
  it.steer = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  it.aim = (k('KeyE') ? 1.6 : 0) * DT - (k('KeyQ') ? 1.6 : 0) * DT;
  it.dist = ((k('KeyR') ? 1 : 0) - (k('KeyF') ? 1 : 0)) * 0.6 * DT; // fraction of the range
  it.distAbs = NaN;
  if (lockedPtr) { it.aim += mouseDX * 0.0025; it.dist += -mouseDY / 520; }
  else if (mouseOver && device === 'mouse' && state === 'play') {
    // No pointer lock (a sandboxed page): turn at the screen edges, and the ring follows the
    // cursor's distance across the ground.
    const off = (mouseX - 0.5) * 2; if (Math.abs(off) > 0.12) it.aim += Math.sign(off) * ((Math.abs(off) - 0.12) / 0.88) ** 2 * 2.4 * DT;
    _ndc.set(mouseX * 2 - 1, -(mouseY * 2 - 1)); ray.setFromCamera(_ndc, camera);
    if (ray.ray.intersectPlane(groundPlane, _hit)) { const d = Math.hypot(_hit.x - player.x, _hit.z - player.z); if (d < 140) it.distAbs = d; }
    else if (mouseY < 0.5) it.distAbs = 140;
  }
  if (wheel) { it.dist += -wheel / 2400; wheel = 0; }
  mouseDX = mouseDY = 0;
  it.aim += touchAimDX * 0.0055; it.dist += -touchAimDY / 300; touchAimDX = touchAimDY = 0;
  if (stick) { it.throttle = clamp(-stick.dy / 50, -1, 1); it.steer = clamp(stick.dx / 50, -1, 1); }
  it.fire = mouseFire || touchFire || firePending || k('Space') || testFire; firePending = false;
  if (testDrive) { it.throttle = testDrive.throttle; it.steer = testDrive.steer; }
  it.cancel = mouseCancel; mouseCancel = false;
  it.club = pressed.has('Digit1') ? 'putter' : pressed.has('Digit2') ? 'iron' : pressed.has('Digit3') ? 'driver' : null;
  it.cycle = pressed.has('Tab');
  if (pressed.has('KeyC')) setCaddie(!caddie);
  if (pressed.has('KeyH')) setHcp(HCP[(HCP.indexOf(hcp) + 1) % 3]);
  if (pressed.has('KeyT')) setRig(rig === 'swing' ? 'cannon' : 'swing');
  pressed.clear();
  pollPad(it);
  it.dist *= span; // fractions of the range -> metres
  if (state !== 'play') { it.throttle = it.steer = it.aim = it.dist = 0; it.distAbs = NaN; it.fire = false; }
  return it;
}
function step() {
  simT += DT;
  const it = gather();
  if (it.club) { setClub(it.club); if (caddie) setCaddie(false); }
  // targets: positions and smoothed velocity (a game would read these off the network)
  for (const t of targets) {
    const r = t.ref; let on = false, x = 0, z = 0, left = Infinity;
    if (t.kind === 'cart') { on = r.inv <= 0; x = r.x; z = r.z; }
    else if (t.kind === 'gopher') { on = r.state === 1 && r.t > 0.15; x = r.x; z = r.z; left = r.up - r.t; }
    else { on = r.active && r.bonk <= 0; x = r.x; z = r.z; left = (r.len - r.s) / Math.max(r.speed, 0.1) + 0.1; }
    if (t.px === t.px) {
      const ivx = (x - t.px) / DT, ivz = (z - t.pz) / DT;
      if (Math.hypot(ivx, ivz) > 40) { t.vx = 0; t.vz = 0; t.w = 0; t.vh = NaN; }
      else {
        t.vx = lerp(t.vx, ivx, 0.25); t.vz = lerp(t.vz, ivz, 0.25);
        if (Math.hypot(t.vx, t.vz) > 1.5) { const h = Math.atan2(t.vz, t.vx); if (t.vh === t.vh) t.w = lerp(t.w, clamp(wrap(h - t.vh) / DT, -2, 2), 0.15); t.vh = h; } else { t.w = 0; t.vh = NaN; }
      }
    }
    t.px = x; t.pz = z; t.x = x; t.z = z; t.active = on; t.left = left;
  }
  // driving first, so the latched ring is re-aimed from where the cart now is
  const top = it.throttle >= 0 ? 20 * it.throttle : 7 * it.throttle;
  const dv = top - player.speed, rate = Math.sign(dv) !== Math.sign(player.speed) && player.speed !== 0 ? 24 : it.throttle === 0 ? 6 : 16;
  player.speed += clamp(dv, -rate * DT, rate * DT);
  player.heading = wrap(player.heading + it.steer * 1.7 * clamp(Math.abs(player.speed) / 6, 0, 1) * Math.sign(player.speed || 1) * DT);
  let nx = player.x + Math.cos(player.heading) * player.speed * DT, nz = player.z + Math.sin(player.heading) * player.speed * DT;
  if (inPond(nx, nz, 1.6) || Math.hypot(nx, nz) > 100) { nx = player.x; nz = player.z; player.speed *= -0.3; }
  player.x = nx; player.z = nz;
  // A shot in progress holds its ring still on the ground, so what you marked is what gets hit.
  if (act.latch) {
    const cx = player.x + Math.cos(player.heading) * PIVOT_F, cz = player.z + Math.sin(player.heading) * PIVOT_F;
    player.off = wrap(Math.atan2(act.lz - cz, act.lx - cx) - player.heading); player.dist = Math.hypot(act.lx - cx, act.lz - cz);
  }
  // assist
  focus = null; ready = false;
  let aim = it.aim, dd = it.dist;
  if (state === 'play' && hcp === 'bogey') {
    focus = pickNearRing();
    if (focus && caddieSolve(focus, sol)) {
      const tn = TUNE.bogey[device], ey = wrap(sol.yaw - yawOf()), ed = sol.range - player.dist, near = Math.hypot(sol.x - ringX(), sol.z - ringZ());
      if (near < 2.5) { const f = tn.friction + (1 - tn.friction) * (near / 2.5); aim *= f; dd *= f; }
      if (tn.magnet > 0 && (Math.abs(it.aim) > 1e-5 || Math.abs(it.dist) > 1e-4) && near < 8) { aim += ey * tn.magnet; dd += ed * tn.magnet; }
    } else focus = null;
  } else if (state === 'play' && hcp === 'beginner') {
    const tn = TUNE.beginner[device];
    if (lock && (!lock.active || !caddieSolve(lock, sol))) { lockLost += DT; if (lockLost > 0.35) lock = null; } else lockLost = 0;
    if (lock && Math.abs(wrap(Math.atan2(lock.z - player.z, lock.x - player.x) - yawOf())) > 60 * D2R) lock = null;
    if (it.cycle) { const nxt = pickTarget(60, lock); if (nxt) { lock = nxt; lockAge = 0; sfx.lock(); } }
    if (!lock && act.phase === 'ready') { const c = pickTarget(tn.cone); if (c) { lock = c; lockAge = 0; sfx.lock(); } }
    if (lock && caddieSolve(lock, sol)) {
      lockAge += DT; focus = lock;
      if (caddie && act.phase === 'ready' && sol.club !== player.club) { setClub(sol.club, true); caddieToast(sol.club); }
      const busy = it.fire || act.phase === 'back' || act.phase === 'top' || act.phase === 'down' || act.phase === 'charge' || act.phase === 'wait';
      if (busy) { aim += clamp(wrap(sol.yaw - yawOf()), -tn.slew * DT, tn.slew * DT); dd += clamp(sol.range - player.dist, -70 * DT, 70 * DT); }
      ready = Math.abs(wrap(sol.yaw - yawOf())) < 0.8 * D2R && Math.abs(sol.range - player.dist) < 1.5;
    }
  } else lock = null;
  // aim: turret yaw and ring distance
  player.off = wrap(player.off + aim);
  if (it.distAbs === it.distAbs && !act.latch && hcp !== 'beginner') player.dist = it.distAbs; else player.dist += dd;
  if (caddie && act.phase === 'ready' && !(hcp === 'beginner' && focus)) { const want = caddieClub(player.dist, player.club); if (want !== player.club) { setClub(want, true); caddieToast(want); } }
  const [lo, hi] = rangeOf(rig, player.club); player.dist = clamp(player.dist, caddie ? 6 : lo, caddie ? 100 : hi);
  if (act.latch) { const cx = player.x + Math.cos(player.heading) * PIVOT_F, cz = player.z + Math.sin(player.heading) * PIVOT_F; act.lx = cx + Math.cos(yawOf()) * player.dist; act.lz = cz + Math.sin(yawOf()) * player.dist; }
  stepShot(it);
  prevFire = it.fire;
  stepBots(); stepGophers(); stepDucks(); stepBalls(); stepFx();
  if (state === 'play') { timeLeft -= DT; if (timeLeft <= 0) { timeLeft = 0; finish(); } }
}
function latchRing() { act.latch = true; act.lx = ringX(); act.lz = ringZ(); }
function stepShot(it) {
  const club = player.club, press = it.fire && !prevFire, release = !it.fire && prevFire, repeat = it.fire && club === 'putter';
  act.since += DT;
  if (it.cancel && ['back', 'top', 'charge', 'wait'].includes(act.phase)) { act.phase = 'ready'; act.latch = false; player.needle = 0; act.t = 0; popText('BACKED OFF', ringX(), 1.2, ringZ(), 'miss'); return; }
  if (rig === 'swing') {
    const sw = SWING[club];
    switch (act.phase) {
      case 'ready':
        if (press || repeat) { act.phase = 'back'; act.t = 0; act.len = swingLen(club, player.dist); act.auto = false; act.pure = false; act.from = pose.slice(); latchRing(); }
        break;
      case 'back':
        act.t += DT; if (release) act.auto = true;
        if (act.t >= sw.back * act.len - 1e-6) { act.phase = 'top'; act.t = 0; if (act.auto || !it.fire || club === 'putter') toDown(club); }
        break;
      case 'top':
        act.t += DT;
        if (!it.fire) { act.pure = act.t <= PURE_WINDOW; toDown(club); }
        break;
      case 'down':
        act.t += DT;
        if (act.t >= sw.down - 1e-6) { launch(act.pure); act.phase = 'reload'; act.t = 0; act.latch = false; act.reloadT = Math.max(0.15, CLUBS[club].reload - sw.back * act.len - sw.down); }
        break;
      case 'reload':
        act.t += DT; if (act.t >= act.reloadT) act.phase = 'ready';
        break;
    }
  } else {
    switch (act.phase) {
      case 'ready':
        if (club === 'putter' ? (press || repeat) : press) {
          if (club === 'putter') fireCannon(false); else { act.phase = 'charge'; act.t = 0; latchRing(); }
        }
        break;
      case 'charge':
        act.t += DT; player.needle = Math.min(1, act.t / CHARGE_T);
        if (!it.fire) fireCannon(act.t >= CHARGE_T && act.t <= CHARGE_T + PURE_WINDOW);
        break;
      case 'wait':
        act.t += DT; if (ready || act.t > 0.4) { launch(act.pure); afterCannon(); }
        break;
      case 'reload':
        act.t += DT; if (act.t >= act.reloadT) act.phase = 'ready';
        break;
    }
  }
}
function toDown(club) { act.phase = 'down'; act.t = 0; sfx.whoosh(club); }
function fireCannon(pure) {
  if (hcp === 'beginner' && lock && sol.ok && !ready) { act.phase = 'wait'; act.t = 0; act.pure = pure; if (!act.latch) latchRing(); return; }
  launch(pure); afterCannon();
}
function afterCannon() { act.phase = 'reload'; act.t = 0; act.latch = false; act.reloadT = CLUBS[player.club].reload; player.needle = 0; }
function launch(pure) {
  const club = player.club, c = CLUBS[club], b = balls.find((x) => x.state === 0); if (!b) return;
  const assisted = hcp === 'beginner' && !!lock && sol.ok;
  // The ball leaves the tee (or muzzle) for the ring, so what the ring marks is where it lands.
  originFor(rig, club, yawOf(), player.x, player.z, player.heading, org);
  const rx = ringX(), rz = ringZ();
  let yaw = Math.atan2(rz - org.z, rx - org.x); if (assisted) yaw += (R() * 2 - 1) * c.wobble * 0.35 * D2R;
  shotFor(rig, club, Math.hypot(rx - org.x, rz - org.z), shot);
  Object.assign(b.s, org); setLaunch(b.s, club, shot.v, yaw);
  b.state = 1; b.club = club; b.pure = pure; b.dmg = c.dmg + (pure ? 1 : 0); b.scored = false; b.near = false; b.t = 0; b.life = 8; b.m.visible = true; b.m.material = pure ? pureMat : ballMat;
  // Shaping follows the lock (Beginner) or the lead the ring is sitting on (Bogey).
  b.home = null; b.shapeA = SHAPE[hcp];
  if (b.shapeA > 0 && sol.ok && focus && (hcp === 'beginner' ? focus === lock : Math.hypot(sol.x - ringX(), sol.z - ringZ()) < 3)) b.home = focus;
  shots++; stats.shotsBy[club]++; player.kick = rig === 'cannon' ? 1 : 0.5; act.since = 0;
  if (rig === 'cannon') { player.recoil = 1; player.spin += Math.PI / 2; player.gat += (Math.PI * 2) / 3; burst(org.x, org.y, org.z, 0xffffff, 10, 3.2, 0.12, 0.4, 2, 0.5, Math.cos(yaw) * 4, Math.sin(yaw) * 4); sfx.foomp(club); }
  else { burst(org.x, org.y - 0.1, org.z, 0x9be07c, 5, 2, 0.06, 0.8); sfx.thwack(club); }
  if (pure) { stats.pures++; popText(rig === 'swing' ? 'PURED IT! +1' : 'FLUSH! +1', org.x, org.y + 1.4, org.z, 'gold'); sfx.pure(); }
  updateHud(true);
}
function stepBots() {
  for (const b of bots) {
    b.change -= DT; if (b.change <= 0) { b.target = R() < 0.12 ? 5 + R() * 3 : b.lo + R() * (b.hi - b.lo); b.change = 2.5 + R() * 2.5; }
    b.speed += clamp(b.target - b.speed, -5 * DT, 5 * DT); b.u = (b.u + (b.speed * DT) / b.len) % 1;
    const p = b.curve.getPointAt(b.u), t = b.curve.getTangentAt(b.u);
    b.x = p.x; b.z = p.z; b.heading = Math.atan2(t.z, t.x);
    b.inv -= DT; b.flash = Math.max(0, b.flash - DT * 3); b.wob = Math.max(0, b.wob - DT); b.fore -= DT;
  }
}
function stepGophers() {
  {
    popClock -= DT;
    const up = burrows.filter((b) => b.state === 1).length;
    if (popClock <= 0 && up < 7) {
      popClock = 0.55 + R() * 0.8;
      const fx = Math.cos(yawOf()), fz = Math.sin(yawOf());
      const pool = burrows.filter((b) => { if (b.state !== 0 || b.rest > 0) return false; const dx = b.x - player.x, dz = b.z - player.z, d = Math.hypot(dx, dz); return d > 10 && d < 70 && (dx * fx + dz * fz) / d > -0.2; });
      const b = pool.length ? pool[(R() * pool.length) | 0] : null;
      if (b) { b.state = 1; b.t = 0; b.up = 4.5 + R() * 2.5; b.golden = R() < 1 / 8; b.look = Math.atan2(player.z - b.z, player.x - b.x); sfx.pop(Math.hypot(b.x - player.x, b.z - player.z)); burst(b.x, 0.4, b.z, 0x7a5532, 6, 2.2, 0.12, 1.2); }
    }
  }
  for (const b of burrows) {
    b.rest -= DT;
    if (b.state === 1) { b.t += DT; if (b.t > b.up) { b.state = 0; b.rest = 2; } }
    else if (b.state === 2) { b.t += DT; if (b.t > 1.2) { b.state = 0; b.rest = 2.5; } }
  }
  for (const r of runners) {
    if (!r.active) {
      r.wait -= DT;
      if (r.wait <= 0) {
        const a = burrows[(R() * burrows.length) | 0]; const opts = burrows.filter((b) => b !== a && b.state === 0 && Math.hypot(b.x - a.x, b.z - a.z) > 14 && Math.hypot(b.x - a.x, b.z - a.z) < 40 && !segHitsPond(a, b));
        if (a.state === 0 && opts.length) { const b = opts[(R() * opts.length) | 0]; Object.assign(r, { active: true, ax: a.x, az: a.z, bx: b.x, bz: b.z, s: 0, len: Math.hypot(b.x - a.x, b.z - a.z), speed: 4.5 + R() * 2.5, golden: R() < 1 / 6, bonk: 0, x: a.x, z: a.z }); burst(a.x, 0.3, a.z, 0x7a5532, 8, 2.5, 0.12, 1.2); }
        else r.wait = 0.5;
      }
      continue;
    }
    if (r.bonk > 0) { r.bonk += DT; if (r.bonk > 1.2) { r.active = false; r.wait = 2 + R() * 3; } continue; }
    r.s += r.speed * DT;
    const f = Math.min(1, r.s / r.len); r.x = lerp(r.ax, r.bx, f); r.z = lerp(r.az, r.bz, f);
    r.dust -= DT; if (r.dust <= 0) { r.dust = 0.12; burst(r.x, 0.1, r.z, 0x9c7a50, 1, 0.6, 0.1, 0.6, 3, 0.5); }
    if (f >= 1) { r.active = false; r.wait = 1.5 + R() * 3; burst(r.bx, 0.3, r.bz, 0x7a5532, 8, 2.5, 0.12, 1.2); }
  }
}
function segHitsPond(a, b) { for (let i = 0; i <= 10; i++) { const f = i / 10; if (inPond(lerp(a.x, b.x, f), lerp(a.z, b.z, f), 2)) return true; } return false; }
function stepDucks() {
  for (const d of ducks) {
    d.panic = Math.max(0, d.panic - DT);
    if (d.leader && d.panic <= 0) { const L = d.leader; const dx = L.x - d.x, dz = L.z - d.z, dist = Math.hypot(dx, dz); d.tx = L.x - (dx / (dist || 1)) * 0.7; d.tz = L.z - (dz / (dist || 1)) * 0.7; d.speed = clamp(dist - 0.6, 0, 1.6); }
    else if (d.panic <= 0) { if (Math.hypot(d.tx - d.x, d.tz - d.z) < 0.6 || R() < 0.002) { let x, z; do { x = POND.x + (R() - 0.5) * 2 * POND.rx; z = POND.z + (R() - 0.5) * 2 * POND.rz; } while (!inPond(x, z, -3)); d.tx = x; d.tz = z; } d.speed = lerp(d.speed, 0.7, 0.02); }
    const want = Math.atan2(d.tz - d.z, d.tx - d.x); d.h += clamp(wrap(want - d.h), -2.5 * DT, 2.5 * DT);
    const sp = d.panic > 0 ? 3.2 : d.speed;
    let nx = d.x + Math.cos(d.h) * sp * DT, nz = d.z + Math.sin(d.h) * sp * DT;
    if (!inPond(nx, nz, -1.2)) { d.h += Math.PI * 0.6; nx = d.x; nz = d.z; }
    d.x = nx; d.z = nz;
    d.ripple -= DT * (sp > 1 ? 3 : 1); if (d.ripple <= 0 && d.kind !== 'chick') { d.ripple = 1.1; ripple(d.x - Math.cos(d.h) * 0.4, d.z - Math.sin(d.h) * 0.4, 0.9, 1.8); }
    if (d.kind === 'drake' || (d.kind === 'hen' && !d.leader)) { d.quack -= DT; if (d.quack <= 0) { d.quack = 7 + R() * 14; const dist = Math.hypot(d.x - player.x, d.z - player.z); if (dist < 45 && state === 'play') sfx.quack(dist); } }
  }
}
function scareDucks(x, z) {
  let near = Infinity;
  for (const d of ducks) { const dist = Math.hypot(d.x - x, d.z - z); if (dist < 10) { d.panic = 1.6 + R(); d.h = Math.atan2(d.z - z, d.x - x) + (R() - 0.5) * 0.6; d.tx = d.x + Math.cos(d.h) * 6; d.tz = d.z + Math.sin(d.h) * 6; near = Math.min(near, dist); } }
  if (near < 10) { sfx.quack(Math.hypot(x - player.x, z - player.z), true); popText('DUCK HOOK!', x, 2, z, 'miss'); }
}
function drawWorld(t) {
  // gophers
  for (const b of burrows) {
    const m = b.mesh;
    m.n.visible = m.g.visible = false;
    if (b.state === 1) {
      const gm = b.golden ? m.g : m.n; gm.visible = true;
      const k = Math.min(1, b.t / 0.22, Math.max(0, (b.up - b.t) / 0.22));
      const bounce = b.t > 0.22 && b.t < 0.52 ? Math.sin(((b.t - 0.22) / 0.3) * Math.PI) * 0.12 : 0;
      gm.position.set(b.x, -1.25 * (1 - k) + bounce + Math.sin(t * 6 + b.look) * 0.02, b.z);
      gm.rotation.set(0, -(b.look + Math.sin(t * 1.3 + b.x) * 0.6), 0);
    } else if (b.state === 2) {
      const gm = b.golden ? m.g : m.n; gm.visible = true; const f = b.t / 1.2;
      gm.position.set(b.x, Math.max(-1.3, 2.4 * f * (1 - f) * 4 * 0.5 - f * f * 1.6), b.z); gm.rotation.set(f * 9, -b.look, f * 6);
    }
  }
  for (const r of runners) {
    const m = r.mesh; m.n.visible = m.g.visible = false; if (!r.active) continue;
    const gm = r.golden ? m.g : m.n; gm.visible = true; const h = Math.atan2(r.bz - r.az, r.bx - r.ax);
    if (r.bonk > 0) { const f = r.bonk / 1.2; gm.position.set(r.x, 2.2 * f * (1 - f) * 2, r.z); gm.rotation.set(f * 10, -h, f * 7); gm.scale.setScalar(GOPHER_SCALE * 0.75 * (1 - f * 0.5)); }
    else { const f = r.s / r.len, edge = Math.min(1, f * 6, (1 - f) * 6); gm.position.set(r.x, -0.9 + 0.9 * edge + Math.abs(Math.sin(t * 16)) * 0.18, r.z); gm.rotation.set(0, -h, -0.45); gm.scale.setScalar(GOPHER_SCALE * 0.75); }
  }
  // ducks
  for (const d of ducks) {
    d.g.position.set(d.x, 0.03 + Math.sin(t * 2.2 + d.phase) * 0.025 + (d.panic > 0 ? 0.08 : 0), d.z); d.g.rotation.y = -d.h;
    const flap = d.panic > 0 ? Math.sin(t * 28) * 0.9 + 0.5 : 0;
    for (const w of d.wings) w.w.rotation.x = -w.side * flap;
  }
  // water, flags, drips, clouds, particles, ripples
  water.material.color.setHSL(0.565, 0.56, 0.5 + Math.sin(t * 0.7) * 0.015);
  for (const f of flags) { const a = f.cloth.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const x0 = f.base[i * 3] + 0.55; a.array[i * 3 + 2] = Math.sin(t * 5 - x0 * 4) * 0.12 * x0; } a.needsUpdate = true; f.cloth.geometry.computeVertexNormals(); }
  for (const d of drips) d.drop.position.y = 0.66 - d.t * d.t * 0.3;
  for (const c of clouds) { c.position.x += 0.6 / 60; if (c.position.x > 220) c.position.x = -220; }
  for (let i = 0; i < PART_N; i++) { const p = P_[i]; if (p.life > 0) { const s = p.s * Math.min(1, (p.life / p.max) * 1.6); _m.compose(_p.set(p.x, p.y, p.z), _q.identity(), _s.set(s, s, s)); } else _m.makeScale(0, 0, 0); fxMesh.setMatrixAt(i, _m); }
  fxMesh.instanceMatrix.needsUpdate = true;
  for (const r of ripples) { if (!r.m.visible) continue; r.life -= 1 / 60; if (r.life <= 0) { r.m.visible = false; continue; } const f = 1 - r.life / r.max; r.m.scale.setScalar(r.size * (0.3 + f)); r.m.material.opacity = 0.55 * (1 - f); }
}
// ---------- balls: flight, roll, hits ----------
const HIT_WORD = { putter: 'PUTT!', iron: 'DART!', driver: 'BOMB!' };
function killBall(b) { b.state = 0; b.m.visible = false; }
function stepBalls() {
  for (const b of balls) {
    if (b.state === 0) continue;
    b.life -= DT; b.t += DT;
    if (b.home && b.s.phase !== 3) shapeBall(b);
    const s = b.s, was = s.phase, landed = advance(s);
    if ((was === 1 || was === 2) && !b.scored) {
      for (const bot of bots) {
        if (bot.inv > 0) continue;
        const d = Math.hypot(s.x - bot.x, s.z - bot.z);
        if (d < HULL_R + BALL_R && s.y < HULL_H) { hitCart(b, bot); break; }
        if (d < 4 && !b.near) b.near = bot;
      }
      if (!b.scored) for (const g of burrows) { if (g.state === 1 && g.t > 0.15 && Math.hypot(s.x - g.x, s.y - 0.6, s.z - g.z) < 1.2) { bonk(b, g, false); break; } }
      if (!b.scored) for (const r of runners) { if (r.active && r.bonk <= 0 && Math.hypot(s.x - r.x, s.y - 0.45, s.z - r.z) < 1.1) { bonk(b, r, true); break; } }
    }
    if (landed) {
      if (inPond(s.x, s.z)) { splash(s.x, s.z); killBall(b); if (state === 'play' && !b.scored) popText('WET!', s.x, 1.5, s.z, 'miss'); continue; }
      const turf = onGreen(s.x, s.z) ? 0x86d466 : inBunker(s.x, s.z) ? 0xecdcaa : 0x5fae44;
      burst(s.x, 0.1, s.z, turf, b.club === 'iron' ? 10 : 5, b.club === 'iron' ? 2.6 : 2, 0.09, 0.8);
      if (b.club === 'iron' && !b.scored) divot(b);
      if (b.club !== 'putter' && !b.scored && state === 'play') { if (b.near) fore(b.near); else popText('MISS', s.x, 1.2, s.z, 'miss'); }
    }
    if (was === 2 && s.phase === 3 && !b.scored && state === 'play') { if (b.near) fore(b.near); else popText('SHORT', s.x, 1.0, s.z, 'miss'); }
    if (s.phase === 2 && R() < 0.25) burst(s.x, 0.08, s.z, 0x5fae44, 1, 0.8, 0.06, 0.5, 4, 0.35);
    if (s.phase !== 1 && inPond(s.x, s.z)) { splash(s.x, s.z); killBall(b); continue; }
    if (s.phase === 3 && Math.hypot(s.vx, s.vz) < 0.25 && s.y <= BALL_R + 0.02) b.rest = (b.rest || 0) + DT; else b.rest = 0;
    if (Math.hypot(s.x, s.z) > 150 || b.life <= 0 || b.rest > 0.7) killBall(b);
  }
}
// A draw or a fade: bend toward where the target will be when the ball gets there.
function shapeBall(b) {
  const s = b.s, t = b.home; if (!t.active) { b.home = null; return; }
  let T;
  if (s.phase === 1) { const gg = G * s.g, h = Math.max(0, s.y - BALL_R); T = (s.vy + Math.sqrt(s.vy * s.vy + 2 * gg * h)) / gg; }
  else T = Math.hypot(t.x - s.x, t.z - s.z) / Math.max(1, Math.hypot(s.vx, s.vz));
  if (!(T > 0.06) || T > 6) return;
  predict(t, T);
  const ex = pred.x - (s.x + s.vx * T), ez = pred.z - (s.z + s.vz * T);
  let ax = (2 * ex) / (T * T), az = (2 * ez) / (T * T); const a = Math.hypot(ax, az);
  if (a > b.shapeA) { ax *= b.shapeA / a; az *= b.shapeA / a; }
  s.vx += ax * DT; s.vz += az * DT;
}
function hitCart(b, bot) {
  const s = b.s; b.scored = true; s.phase = 3; s.vx *= -0.25; s.vz *= -0.25; s.vy = Math.abs(s.vy) * 0.3 + 2;
  bot.inv = 0.6; bot.flash = 1; bot.wob = b.club === 'driver' ? 0.9 : 0.6;
  if (b.club === 'driver') bot.speed *= 0.4; // a stinger knocks the cart off its line
  stats.cartBy[b.club]++;
  if (state === 'play') { score += b.dmg; hits++; cartHits++; popText(`${HIT_WORD[b.club]} +${b.dmg}`, bot.x, 3.4, bot.z, b.pure ? 'gold' : ''); updateHud(true); }
  burst(s.x, s.y, s.z, 0xf6c343, 14, 6, 0.12, 0.8); burst(s.x, s.y, s.z, 0xffffff, 8, 4, 0.1, 0.8);
  sfx.clang(Math.hypot(bot.x - player.x, bot.z - player.z));
}
// The iron's landing kicks up a divot: anything close takes a point even on a miss.
function divot(b) {
  const s = b.s, r = CLUBS.iron.splash; let any = false;
  for (const bot of bots) {
    if (bot.inv > 0 || Math.hypot(s.x - bot.x, s.z - bot.z) > r + HULL_R * 0.5) continue;
    bot.inv = 0.6; bot.flash = 0.7; bot.wob = 0.4; any = true;
    if (state === 'play') { score += 1; cartHits++; popText('DIVOT! +1', bot.x, 3.2, bot.z, ''); }
    sfx.clang(Math.hypot(bot.x - player.x, bot.z - player.z) + 20);
  }
  for (const g of burrows) if (g.state === 1 && g.t > 0.15 && Math.hypot(s.x - g.x, s.z - g.z) < 2) { bonk(b, g, false); any = true; break; }
  if (any) { b.scored = true; stats.divots++; if (state === 'play') { hits++; updateHud(true); } }
  ripple(s.x, s.z, r, 0.6, 0.08); burst(s.x, 0.2, s.z, 0x7a5532, 10, 3.2, 0.1, 1.2);
}
function fore(bot) {
  if (bot.fore > 0) return; bot.fore = 1.6; bot.wob = Math.max(bot.wob, 0.3);
  if (state === 'play') popText('FORE!', bot.x, 3.2, bot.z, 'miss');
}
function bonk(b, g, runner) {
  const s = b.s; b.scored = true; s.phase = 3; s.vx *= -0.2; s.vz *= -0.2; s.vy = 2;
  const pts = (g.golden ? 3 : 1) + (runner ? 1 : 0) + (b.pure ? 1 : 0);
  if (runner) g.bonk = 1e-4; else { g.state = 2; g.t = 0; }
  if (state === 'play') { score += pts; hits++; gophers++; popText((g.golden ? 'GOLDEN GOPHER! +' : runner ? 'RUNNER! +' : 'HOLE IN ONE! +') + pts, g.x, 2.6, g.z, g.golden || b.pure ? 'gold' : ''); updateHud(true); }
  burst(g.x, 0.8, g.z, g.golden ? 0xf6c343 : 0xffffff, 12, 4.5, 0.1, 1);
  sfx.boing();
}
function splash(x, z) { for (let i = 0; i < 3; i++) ripple(x, z, 1.2 + i * 0.8, 1.2 + i * 0.4); burst(x, 0.1, z, 0xbfe6ff, 16, 3.5, 0.09, 1.6); scareDucks(x, z); sfx.splash(Math.hypot(x - player.x, z - player.z)); }
function stepFx() {
  for (let i = 0; i < PART_N; i++) { const p = P_[i]; if (p.life <= 0) continue; p.life -= DT; p.vy -= p.g * DT; p.x += p.vx * DT; p.y += p.vy * DT; p.z += p.vz * DT; if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; } }
  for (const d of drips) { d.t += DT / 0.9; if (d.t >= 1) { d.t = 0; ripple(d.x, d.z, 0.13, 0.5, 0.345); } }
}

// ---------- posing the rigs ----------
const easeOut = (x) => 1 - (1 - x) * (1 - x), easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x));
let pitchShown = CLUBS.iron.launch, recoilShown = 0, spinShown = 0, gatShown = 0, needleShown = 0;
function poseRigs(dt) {
  const club = player.club;
  for (const k of ORDER) { SW['club_' + k].visible = k === club; CN['bar_' + k].visible = k === club; }
  if (rig === 'swing') {
    const sw = SWING[club], L = act.len;
    let h = 0, w = 0;
    if (act.phase === 'back') { const e = easeOut(clamp(act.t / (sw.back * L), 0, 1)); h = lerp(act.from[0], sw.top[0] * L, e); w = lerp(act.from[1], sw.top[1] * L, e); }
    else if (act.phase === 'top') { h = sw.top[0] * L; w = sw.top[1] * L; }
    else if (act.phase === 'down') {
      // Accelerating into the ball, and the wrist holds its cock until late: the lag that makes a
      // swing look like a swing. Both reach zero exactly at impact.
      const e = clamp(act.t / sw.down, 0, 1); h = sw.top[0] * L * (1 - e * e); w = sw.top[1] * L * (1 - e * e * e);
    } else if (act.phase === 'reload') {
      const f = sw.follow, t = act.t;
      if (t < f) { const e = easeOut(t / f); h = sw.fin[0] * L * e; w = sw.fin[1] * L * e; }
      else { const e = easeInOut(clamp((t - f) / Math.max(0.12, act.reloadT - f), 0, 1)); h = sw.fin[0] * L * (1 - e); w = sw.fin[1] * L * (1 - e); }
    } else { h = lerp(pose[0], 0, 0.3); w = lerp(pose[1], 0, 0.3); }
    pose[0] = h; pose[1] = w;
    SW.sw_arm.rotation.x = h * D2R; SW.sw_wrist.rotation.x = w * D2R;
    // The auto-tee: the struck ball is gone, and the next one rises out of the mat.
    const k = clamp((act.since - 0.08) / TEE_UP, 0, 1), drop = (1 - easeOut(k)) * 0.32;
    SW.sw_ball.visible = k > 0; SW.sw_ball.position.y = TEE_Y.ball - drop; SW.sw_tee.position.y = TEE_Y.tee - drop * 0.6;
  } else {
    pitchShown = lerp(pitchShown, CLUBS[club].launch, 1 - Math.exp(-dt * 12));
    CN.cn_pitch.rotation.x = -pitchShown * D2R;
    player.recoil = Math.max(0, player.recoil - dt * 4.5);
    const r = player.recoil; recoilShown = r > 0.75 ? (1 - r) / 0.25 : r / 0.75; // snap back, ease home
    CN.cn_recoil.position.z = -0.13 * recoilShown;
    spinShown = lerp(spinShown, player.spin, 1 - Math.exp(-dt * 14)); gatShown = lerp(gatShown, player.gat, 1 - Math.exp(-dt * 18));
    CN.cn_drum_l.rotation.x = spinShown; CN.cn_drum_r.rotation.x = spinShown; CN.bar_putter.rotation.z = gatShown;
    const idle = act.phase === 'ready' ? 0.25 : act.phase === 'reload' ? 0.25 * clamp(act.t / act.reloadT, 0, 1) : player.needle;
    needleShown = lerp(needleShown, idle, 1 - Math.exp(-dt * 20));
    CN.cn_needle.rotation.z = (-130 + 175 * needleShown) * D2R;
  }
}

// ---------- drawing ----------
let last = performance.now(), acc = 0, shake = 0;
const camPos = new THREE.Vector3(0, 6, 80), camLook = new THREE.Vector3();
function draw(now) {
  const frame = Math.min(0.1, (now - last) / 1000); acc += frame; last = now;
  let n = 0; while (acc >= DT && n < 6) { step(); acc -= DT; n++; }
  if (n === 6) acc = 0;
  const t = simT;
  placeCart(player.mesh, player.x, player.z, player.heading, player.off);
  poseRigs(frame);
  for (const b of bots) {
    const wob = Math.sin(b.wob * 30) * b.wob * 0.25;
    placeCart(b.mesh, b.x, b.z, b.heading + wob, 0);
    b.mesh.mat.emissive.setRGB(b.flash, b.flash * 0.85, b.flash * 0.5);
  }
  drawWorld(t);
  for (const b of balls) if (b.state) { b.m.position.set(b.s.x, b.s.y, b.s.z); b.m.rotation.x += 0.3; }
  // camera: behind the turret, like the game's chase camera, looking further out for long shots
  const yaw = yawOf(); player.kick = Math.max(0, player.kick - 0.08); shake = player.kick * 0.1;
  const portrait = innerHeight > innerWidth;
  const back = portrait ? 10 : 8, up = portrait ? 5.4 : 4.4;
  const want = _p.set(player.x - Math.cos(yaw) * back, up, player.z - Math.sin(yaw) * back);
  camPos.lerp(want, state === 'play' ? 0.35 : 0.08);
  camera.position.copy(camPos); camera.position.y += (R() - 0.5) * shake;
  const lookD = clamp(player.dist * 0.6, 14, 36);
  camLook.set(player.x + Math.cos(yaw) * lookD, 0.6, player.z + Math.sin(yaw) * lookD);
  camera.lookAt(camLook);
  sun.position.set(player.x - 40, 80, player.z + 30); sun.target.position.set(player.x + Math.cos(yaw) * 15, 0, player.z + Math.sin(yaw) * 15);
  drawAssist();
  renderer.render(scene, camera);
  updateOverlays();
  updateHud(false);
  requestAnimationFrame(draw);
}
// A shot from the muzzle or tee now, checked against target t on its current path.
const arcPts = new Float32Array(ARC_N * 3); let arcCount = 0;
const simS = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 1, roll: false, bite: false, phase: 1 };
function simulate(club, yaw, dist, t, lat, writeArc) {
  // Same as launch(): from the tee or muzzle to the ring at (yaw, dist) from the pivot.
  originFor(rig, club, yaw, player.x, player.z, player.heading, org);
  const rx = player.x + Math.cos(player.heading) * PIVOT_F + Math.cos(yaw) * dist, rz = player.z + Math.sin(player.heading) * PIVOT_F + Math.sin(yaw) * dist;
  shotFor(rig, club, Math.hypot(rx - org.x, rz - org.z), shot);
  Object.assign(simS, org); setLaunch(simS, club, shot.v, Math.atan2(rz - org.z, rx - org.x));
  let hit = false, n = 0;
  if (writeArc) { arcPts[0] = simS.x; arcPts[1] = simS.y; arcPts[2] = simS.z; n = 1; }
  for (let i = 1; i < 600; i++) {
    const was = simS.phase; advance(simS); const time = i * DT;
    if (t && !hit && (was === 1 || was === 2) && lat + time < t.left) {
      predict(t, lat + time);
      hit = t.kind === 'cart' ? Math.hypot(simS.x - pred.x, simS.z - pred.z) < t.radius && simS.y < HULL_H : Math.hypot(simS.x - pred.x, simS.y - t.hc, simS.z - pred.z) < t.radius;
    }
    const done = simS.phase === 3;
    if (writeArc && n < ARC_N && (i % (club === 'putter' ? 4 : 3) === 0 || done)) { arcPts[n * 3] = simS.x; arcPts[n * 3 + 1] = simS.y; arcPts[n * 3 + 2] = simS.z; n++; }
    if (done || (hit && !writeArc)) break;
  }
  if (writeArc) arcCount = n;
  return hit;
}
function pureOpen() { return rig === 'swing' ? act.phase === 'top' && act.t <= PURE_WINDOW && player.club !== 'putter' : act.phase === 'charge' && act.t >= CHARGE_T && act.t <= CHARGE_T + PURE_WINDOW; }
function drawAssist() {
  const club = player.club, playing = state === 'play';
  const showSol = !!focus && sol.ok && hcp !== 'scratch';
  const lat = latency(club, player.dist);
  const willHit = simulate(club, yawOf(), player.dist, showSol ? focus : null, lat, true);
  arc.count = playing ? arcCount : 0;
  for (let i = 0; i < arcCount; i++) { _m.makeTranslation(arcPts[i * 3], arcPts[i * 3 + 1], arcPts[i * 3 + 2]); arc.setMatrixAt(i, _m); }
  arc.instanceMatrix.needsUpdate = true;
  const good = showSol && willHit, pure = pureOpen(), reloading = act.phase === 'reload';
  const col = pure ? 0xf6c343 : good ? 0x7dff6a : 0xffffff;
  arcMat.color.set(col); arcMat.opacity = reloading ? 0.35 : 0.85;
  aimRing.visible = playing;
  aimRing.position.set(ringX(), 0.07, ringZ());
  const pulse = act.latch ? 1 + Math.sin(simT * 18) * 0.05 : 1;
  ringScaled.scale.setScalar(pulse * clamp(Math.hypot(ringX() - camera.position.x, ringZ() - camera.position.z) / 22, 1, 3.2));
  ringOuter.material.color.set(col); ringOuter.material.opacity = reloading ? 0.5 : 0.95;
  pin.rotation.y = Math.PI / 2 - yawOf(); pin.userData.flag.material.color.set(pure ? 0xf6c343 : good ? 0x3da35d : 0xf28c28);
  splashRing.visible = club === 'iron'; splashRing.scale.setScalar(CLUBS.iron.splash);
  APP.dataset.onTarget = good ? '1' : '';
  leadRing.visible = leadDot.visible = showSol && playing;
  pathDots.count = 0;
  if (showSol && playing) {
    const p = 1 + Math.sin(simT * 8) * 0.06, sz = focus.kind === 'cart' ? 1 : 0.85;
    leadRing.position.set(sol.x, 0.08, sol.z); leadRing.scale.setScalar(sz * p);
    leadRing.material.color.set(good ? 0x7dff6a : 0xf6c343); leadDot.material.color.copy(leadRing.material.color);
    leadDot.position.set(sol.x, focus.hc + 1.6 + Math.sin(simT * 4) * 0.12, sol.z); leadDot.rotation.y = simT * 2;
    if (Math.hypot(focus.vx, focus.vz) > 0.5) { pathDots.count = PATH_N; for (let i = 0; i < PATH_N; i++) { predict(focus, ((i + 1) / (PATH_N + 1)) * sol.time); _m.makeTranslation(pred.x, 0.25, pred.z); pathDots.setMatrixAt(i, _m); } pathDots.instanceMatrix.needsUpdate = true; }
  }
}

// ---------- HUD ----------
const hud = { pts: $('pts'), acc: $('acc'), timer: $('timer'), status: $('status'), fill: $('t-fill'), win: $('t-window'), tlabel: $('t-label'), tempo: $('tempo'), lock: $('lock'), lockLabel: $('lock-label'), tag: $('lead-tag'), device: $('device'), rigBtn: $('rig-btn'), hcpBtn: $('hcp-btn'), caddie: $('caddie'), swingLabel: $('swing-label'), toast: $('toast') };
let lastTimer = '', lastStatus = '', lastTempo = '', toastT = 0;
function caddieToast(club) { hud.toast.textContent = `Caddie: ${CLUBS[club].name.toLowerCase()}, ${CLUBS[club].shot.toLowerCase()}`; hud.toast.classList.add('on'); toastT = 1.4; sfx.caddie(); }
function tempoState() {
  const c = CLUBS[player.club];
  if (act.phase === 'reload') return { fill: clamp(act.t / act.reloadT, 0, 1), cls: 'reload', label: 'reloading' };
  if (rig === 'swing') {
    const sw = SWING[player.club];
    if (act.phase === 'back') return { fill: 0.82 * clamp(act.t / (sw.back * act.len), 0, 1), cls: 'go', label: act.auto ? 'swinging' : 'backswing' };
    if (act.phase === 'top') return { fill: 0.82 + 0.18 * clamp(act.t / PURE_WINDOW, 0, 1), cls: act.t <= PURE_WINDOW ? 'pure' : 'go', label: act.t <= PURE_WINDOW ? 'LET GO!' : 'at the top' };
    if (act.phase === 'down') return { fill: 1, cls: 'go', label: 'swing' };
  } else {
    if (act.phase === 'charge') { const open = act.t >= CHARGE_T && act.t <= CHARGE_T + PURE_WINDOW; return { fill: act.t < CHARGE_T ? 0.82 * act.t / CHARGE_T : 0.82 + 0.18 * clamp((act.t - CHARGE_T) / PURE_WINDOW, 0, 1), cls: open ? 'pure' : 'go', label: open ? 'LET GO!' : act.t < CHARGE_T ? 'pressure' : 'full' }; }
    if (act.phase === 'wait') return { fill: 1, cls: 'go', label: 'lining up' };
  }
  const how = device === 'touch' ? 'tap SWING' : device === 'pad' ? 'tap RT' : 'click';
  return { fill: 0, cls: '', label: player.club === 'putter' ? `${how}, or hold for a stream` : `${how} · hold for ${rig === 'swing' ? 'a pure strike' : 'a flush shot'}` };
}
function updateHud(force) {
  const tl = Math.ceil(timeLeft), ts = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
  if (ts !== lastTimer || force) { hud.timer.textContent = ts; hud.timer.classList.toggle('low', tl <= 10 && state === 'play'); lastTimer = ts; }
  if (force) {
    hud.pts.textContent = score; hud.acc.textContent = `${hits}/${shots} shots`;
    document.querySelectorAll('#clubs [data-club]').forEach((b) => b.classList.toggle('on', b.dataset.club === player.club));
    hud.swingLabel.textContent = rig === 'swing' ? 'SWING' : 'FIRE';
  }
  const ts2 = tempoState(), key = ts2.cls + ts2.label + Math.round(ts2.fill * 50);
  if (key !== lastTempo) { hud.fill.style.width = ts2.fill * 100 + '%'; hud.tempo.className = ts2.cls; hud.tlabel.textContent = ts2.label; swingBtn.style.setProperty('--p', ts2.fill); swingBtn.className = ts2.cls; lastTempo = key; }
  if (toastT > 0) { toastT -= 1 / 60; if (toastT <= 0) hud.toast.classList.remove('on'); }
  swingBtn.classList.toggle('held', touchFire); swingBtn.classList.toggle('ready', ready);
  // status line
  let s = '', cls = '';
  if (state === 'play') {
    const c = CLUBS[player.club], d = Math.round(player.dist);
    if (hcp === 'scratch') s = `${c.name} · ${c.shot} · ${player.club === 'putter' ? `rolls ~${PUTT[rig].live} m` : `${d} m`}`;
    else if (focus && sol.ok) {
      const what = focus.kind === 'cart' ? focus.name : focus.kind === 'runner' ? 'Running gopher' : 'Gopher';
      if (hcp === 'bogey') { s = APP.dataset.onTarget ? `ON TARGET · ${Math.round(sol.range)} m` : `${what} · ${Math.round(sol.range)} m · ${sol.time.toFixed(1)} s`; cls = APP.dataset.onTarget ? 'good' : ''; }
      else { s = ready ? 'READY · SWING' : `LOCKED · ${what} · ${Math.round(sol.range)} m`; cls = ready ? 'good' : 'lock'; if (rig === 'cannon' && ready) s = 'READY · FIRE'; }
    } else s = `${c.name} · ${c.shot} · ${d} m`;
  }
  if (s + cls !== lastStatus) { hud.status.textContent = s; hud.status.className = 'status ' + cls; lastStatus = s + cls; }
}
function project(x, y, z) { _p.set(x, y, z).project(camera); return _p.z < 1 ? [(_p.x * 0.5 + 0.5) * innerWidth, (-_p.y * 0.5 + 0.5) * innerHeight] : null; }
function updateOverlays() {
  const showSol = !!focus && sol.ok && hcp !== 'scratch' && state === 'play';
  const tp = showSol ? project(sol.x, focus.hc + 2.3, sol.z) : null;
  hud.tag.hidden = !tp;
  if (tp) { hud.tag.style.transform = `translate(${tp[0]}px,${tp[1]}px) translate(-50%,-100%)`; const txt = `${sol.time.toFixed(1)} s`; if (hud.tag.textContent !== txt) hud.tag.textContent = txt; hud.tag.classList.toggle('hit', !!APP.dataset.onTarget); }
  const lp = hcp === 'beginner' && lock && state === 'play' ? project(lock.x, lock.hc, lock.z) : null;
  hud.lock.hidden = !lp;
  if (lp) {
    const d = Math.hypot(lock.x - camera.position.x, lock.z - camera.position.z), close = Math.min(1, lockAge / 0.25);
    const size = clamp((lock.kind === 'cart' ? 1500 : 900) / d, 38, 150) * (1.8 - 0.8 * close);
    hud.lock.style.width = hud.lock.style.height = size + 'px';
    hud.lock.style.transform = `translate(${lp[0] - size / 2}px,${lp[1] - size / 2}px)`;
    hud.lock.classList.toggle('ready', ready);
    const label = `${lock.kind === 'cart' ? lock.name : lock.kind === 'runner' ? 'Runner' : 'Gopher'} · ${Math.round(sol.range)} m · ${CLUBS[sol.club].name}`;
    if (hud.lockLabel.textContent !== label) hud.lockLabel.textContent = label;
  }
  for (const p of pops) {
    if (p.life <= 0) continue; p.life -= 1 / 60; const f = 1 - p.life / 1.1; const q = project(p.x, p.y + f * 1.6, p.z);
    if (!q || p.life <= 0) { p.el.style.opacity = 0; continue; }
    p.el.style.opacity = Math.min(1, p.life * 3); p.el.style.transform = `translate(${q[0]}px,${q[1]}px) translate(-50%,-50%) scale(${1 + (1 - Math.min(1, f * 5)) * 0.4})`;
  }
}
const popRoot = $('pops');
const pops = Array.from({ length: 14 }, () => { const el = document.createElement('div'); el.className = 'pop'; el.style.opacity = 0; popRoot.appendChild(el); return { el, life: 0, x: 0, y: 0, z: 0 }; });
let popNext = 0;
function popText(text, x, y, z, cls) { const p = pops[popNext]; popNext = (popNext + 1) % pops.length; p.el.textContent = text; p.el.className = 'pop ' + cls; Object.assign(p, { life: 1.1, x, y, z }); }
const DEVICE_NAMES = { mouse: 'Mac · mouse', touch: 'iPhone / iPad · touch', pad: 'Controller' };
const HCP_HOW = {
  scratch: () => 'no help: the ring is all yours',
  bogey: () => { const tn = TUNE.bogey[device]; return `lead ring · aim slows to ${Math.round(tn.friction * 100)}%${tn.magnet ? ' + gentle pull' : ''} · balls draw a little`; },
  beginner: () => { const tn = TUNE.beginner[device]; return `lock-on ${tn.cone}° · turret turns ${tn.slew} rad/s · balls draw to the lock`; },
};
function updateDeviceLabel() {
  hud.device.textContent = `${DEVICE_NAMES[device]} · ${HCP_HOW[hcp]()}`;
  document.querySelectorAll('.devices [data-dev]').forEach((el) => el.classList.toggle('me', el.dataset.dev === device));
}
const RIG_NAME = { swing: 'Swing-O-Matic', cannon: 'Range Cannon' };
function syncSettings() {
  hud.rigBtn.querySelector('b').textContent = RIG_NAME[rig];
  hud.hcpBtn.querySelector('b').textContent = HCP_NAME[hcp];
  hud.caddie.classList.toggle('on', caddie); hud.caddie.setAttribute('aria-pressed', caddie); hud.caddie.querySelector('small').textContent = caddie ? 'picks clubs' : 'off';
  document.querySelectorAll('[data-rig]').forEach((el) => el.classList.toggle('on', el.dataset.rig === rig));
  document.querySelectorAll('[data-hcp]').forEach((el) => el.classList.toggle('on', el.dataset.hcp === hcp));
  updateDeviceLabel(); updateHud(true);
}
const stop = (el, fn) => { el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', (e) => { e.stopPropagation(); fn(); el.blur(); }); };
document.querySelectorAll('#clubs [data-club]').forEach((b) => stop(b, () => { setClub(b.dataset.club); if (caddie) setCaddie(false); }));
stop(hud.caddie, () => setCaddie(!caddie));
stop(hud.rigBtn, () => setRig(rig === 'swing' ? 'cannon' : 'swing'));
stop(hud.hcpBtn, () => setHcp(HCP[(HCP.indexOf(hcp) + 1) % 3]));
document.querySelectorAll('[data-rig]').forEach((el) => stop(el, () => setRig(el.dataset.rig)));
document.querySelectorAll('[data-hcp]').forEach((el) => stop(el, () => setHcp(el.dataset.hcp)));

// ---------- the card ----------
const card = $('card');
$('go').addEventListener('click', () => start());
function showResults(acc, rec) {
  $('intro').hidden = true; $('results').hidden = false; card.hidden = false;
  $('r-score').textContent = score; $('r-acc').textContent = acc + '%'; $('r-carts').textContent = cartHits; $('r-gophers').textContent = gophers; $('r-pures').textContent = stats.pures;
  $('r-title').textContent = `${score} point${score === 1 ? '' : 's'} · ${RIG_NAME[rig]} · ${HCP_NAME[hcp]}`;
  const rows = [];
  for (const rk of ['swing', 'cannon']) for (const hk of HCP) { const r = rec[rk + '/' + hk]; if (r) rows.push(`<tr${rk === rig && hk === hcp ? ' class="me"' : ''}><td>${RIG_NAME[rk]}</td><td>${HCP_NAME[hk]}</td><td>${r.score}</td><td>${r.acc}%</td><td>${r.shots}</td><td>${r.pures || 0}</td></tr>`); }
  $('r-compare').innerHTML = `<tr><th>Rig</th><th>Handicap</th><th>Points</th><th>Accuracy</th><th>Shots</th><th>Pure</th></tr>${rows.join('')}`;
  $('go').textContent = 'Play again';
}

// ---------- sound (synthesised, starts on the first tap or click) ----------
const sfx = (() => {
  let ac = null, master = null;
  const init = () => { if (ac) return; try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); } catch (_) { ac = null; } };
  const vol = (d) => clamp(1 - (d || 0) / 70, 0.05, 1);
  const tone = (type, f0, f1, dur, gain, delay = 0) => { if (!ac) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02); };
  const noise = (dur, freq, gain, q = 1, sweep = 0) => { if (!ac) return; const n = Math.max(1, (ac.sampleRate * dur) | 0), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n); const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf; f.type = 'bandpass'; f.frequency.setValueAtTime(freq, ac.currentTime); if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, ac.currentTime + dur); f.Q.value = q; g.gain.value = gain; s.connect(f).connect(g).connect(master); s.start(); };
  return {
    init,
    whoosh: (club) => { if (club !== 'putter') noise(0.16, 500, 0.45, 1.2, 2400); },
    thwack: (club) => { if (club === 'driver') { tone('triangle', 1250, 900, 0.18, 0.28); noise(0.06, 3200, 0.7, 2); } else if (club === 'iron') { noise(0.07, 2200, 0.8, 2); tone('triangle', 420, 160, 0.1, 0.3); } else { tone('sine', 900, 700, 0.06, 0.25); noise(0.03, 2600, 0.4, 3); } },
    foomp: (club) => { tone('sine', club === 'driver' ? 120 : 170, 45, 0.22, 0.6); noise(0.22, club === 'putter' ? 1600 : 900, club === 'putter' ? 0.45 : 0.6, 0.8, 300); },
    pure: () => { tone('sine', 1320, 1320, 0.12, 0.14, 0.05); tone('sine', 1760, 1760, 0.18, 0.12, 0.12); },
    boing: () => { tone('sine', 260, 760, 0.28, 0.35); tone('square', 520, 1400, 0.12, 0.06); },
    clang: (d) => { const v = vol(d); tone('square', 880, 600, 0.25, 0.12 * v); tone('sine', 1320, 990, 0.35, 0.18 * v); noise(0.06, 3000, 0.3 * v, 3); },
    splash: (d) => { const v = vol(d); noise(0.45, 900, 0.6 * v, 0.6); },
    quack: (d, loud) => { const v = vol(d) * (loud ? 1 : 0.6); for (const off of [0, 0.16]) { if (!ac) return; const t = ac.currentTime + off, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(330, t + 0.12); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 4; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 * v, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13); o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.15); } },
    pop: (d) => tone('sine', 300, 140, 0.1, 0.12 * vol(d)),
    tick: () => tone('square', 1500, 1500, 0.04, 0.08),
    caddie: () => { tone('triangle', 660, 660, 0.05, 0.08); tone('triangle', 990, 990, 0.07, 0.08, 0.06); },
    lock: () => tone('triangle', 660, 990, 0.08, 0.1),
  };
})();
addEventListener('pointerdown', () => sfx.init(), { once: true });
addEventListener('keydown', () => sfx.init(), { once: true });

// ---------- resize and go ----------
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerHeight > innerWidth ? 78 : 62; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
setRig('swing'); setHcp(hcp); player.club = 'iron';
requestAnimationFrame((tm) => { last = tm; draw(tm); });
window.__lab = { get state() { return state; }, start, stats, balls, solveFor: (t, club) => (solve(club, t, tmpSol) ? { ...tmpSol } : null), caddieSolve: (t) => (caddieSolve(t, tmpSol) ? { ...tmpSol } : null), aimAt: (x, z) => { const cx = player.x + Math.cos(player.heading) * PIVOT_F, cz = player.z + Math.sin(player.heading) * PIVOT_F; player.off = wrap(Math.atan2(z - cz, x - cx) - player.heading); player.dist = Math.hypot(x - cx, z - cz); if (act.latch) { act.lx = x; act.lz = z; } }, SHAPE, CLUBS, latency: () => latency(player.club, player.dist), caddieClub, bots, set testFire(v) { testFire = v; }, set testDrive(v) { testDrive = v; }, get rig() { return rig; }, player, targets, act, sol: () => ({ ...sol, focus: focus && focus.kind }), get score() { return score; }, get shots() { return shots; }, get hits() { return hits; }, setRig, setHcp, setClub, setCaddie, step, launch, LAND, PUTT, rangeOf, shotFor, get lock() { return lock; }, get ready() { return ready; } };
}
