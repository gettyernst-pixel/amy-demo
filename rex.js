/* Amy's T-rex rage. Poke her seven times and, half the time, she charges up (shaking, swelling, glowing,
   sparks rushing in), blows up in a flash, a shockwave and a cloud of smoke, and comes out as a T-rex in her
   own colour. For ten seconds it roars, stomps, spins its tail, jump-slams and roars again, then it poofs back
   into a dizzy, embarrassed Amy.
   The T-rex is a CC0 model ("Cute Red Dino" by Exceptional_3D, poly.pizza), rigged in Blender
   (mascot/amy-rex.glb) and posed here bone by bone, so it moves the same on every phone.
   loadRex() fetches it once; buildRex(gltf, plush) makes one per Amy; rexStep(R, rt, x) poses it rt seconds
   after the tap, at Amy's spot x, and says what the caller should do (Amy, camera, lights, screen, phone). */
import * as THREE from "three";
import { GLTFLoader } from "./vendor/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "./vendor/addons/utils/SkeletonUtils.js";

export const REX_VERSION = "2026-12-07-pro3";   // bump after every Blender export
let GLB = null;
export const loadRex = () => GLB ||= new Promise((res, rej) =>
  new GLTFLoader().load(new URL("./mascot/amy-rex.glb?v=" + REX_VERSION, import.meta.url).href, res, undefined, rej)).catch(e => { GLB = null; throw e });

/* ---------- timing (seconds after the tap) ---------- */
const BOOM = 1.2, BACK = 11.4, DONE = 13.2;
const PHASES = [            // what the T-rex does, back to back; each blends into the next over BLEND seconds
  ["roar",   1.2, 3.0],
  ["stomp",  3.0, 4.8],
  ["spin",   4.8, 5.8],
  ["roarCam",5.8, 7.4],
  ["stomp2", 7.4, 8.6],
  ["jump",   8.6, 9.8],
  ["roarSky",9.8, 10.8],
  ["pant",  10.8, BACK],
];
const BLEND = .18, SIZE = 2.05;   // SIZE: the model is 1.54 m tall in Blender, about 3.2 here (Amy is about 2.3)

/* ---------- little helpers ---------- */
const cl = x => x < 0 ? 0 : x > 1 ? 1 : x;
const sm = x => (x = cl(x), x * x * (3 - 2 * x));
const backOut = (x, c = 2.2) => { x = cl(x) - 1; return 1 + (c + 1) * x ** 3 + c * x ** 2 };
const decay = (dt, k) => dt < 0 ? 0 : Math.exp(-k * dt);
const rnd = s => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) };   // repeatable "random" per index
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const WHITE = new THREE.Color(1, 1, 1), HOT = new THREE.Color("#FF7A2A"), _v = V(), _w = V(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

/* soft textures drawn once on a canvas */
const TEX = {};
function tex(name, draw, size = 128) {
  if (TEX[name]) return TEX[name];
  const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return TEX[name] = t;
}
const puffTex = () => tex("puff", (g, s) => {                 // a fluffy cartoon puff: white, a soft grey underside, soft edge
  const r = s / 2, sh = g.createRadialGradient(r * .78, r * .68, r * .05, r, r, r);
  sh.addColorStop(0, "#ffffff"); sh.addColorStop(.55, "#F8F5F1"); sh.addColorStop(1, "#D6CFC7");
  g.fillStyle = sh; g.fillRect(0, 0, s, s);
  const a = g.createRadialGradient(r, r, 0, r, r, r);
  a.addColorStop(0, "#000"); a.addColorStop(.66, "#000"); a.addColorStop(1, "rgba(0,0,0,0)");
  g.globalCompositeOperation = "destination-in"; g.fillStyle = a; g.fillRect(0, 0, s, s);
});
const streakTex = () => tex("streak", (g, s) => {             // a speed line, bright at the end it's heading for (+x)
  const gr = g.createLinearGradient(0, 0, s, 0);
  gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(.75, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,.2)");
  g.fillStyle = gr; g.beginPath(); g.ellipse(s / 2, s / 2, s / 2, s * .09, 0, 0, Math.PI * 2); g.fill();
});
const glowTex = () => tex("glow", (g, s) => {                 // a hot dot: white core, soft falloff
  const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.25, "rgba(255,255,255,.85)"); gr.addColorStop(.6, "rgba(255,255,255,.25)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
}, 64);
const starTex = () => tex("star", (g, s) => {                 // a little cartoon star for the dizzy bit
  g.translate(s / 2, s / 2); g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? .21 : .46) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r) }
  g.closePath(); g.lineJoin = "round"; g.lineWidth = s * .07; g.strokeStyle = "#E8962A"; g.stroke(); g.fillStyle = "#FFD84A"; g.fill();
});

/* a pool of camera-facing sprites (smoke, dust, stars) */
function sprites(parent, n, map, o = {}) {
  return Array.from({ length: n }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, ...o }));
    s.visible = false; s.renderOrder = o.blending === THREE.AdditiveBlending ? 7 : 6; parent.add(s); return s;
  });
}
/* a cloud of glowing points, one draw call: positions and colours are rewritten every frame */
function points(parent, n, size) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 4), 4));            // rgba: they fade by alpha
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: glowTex(), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
  p.frustumCulled = false; p.visible = false; p.renderOrder = 8; parent.add(p); return p;
}
function ring(parent, inner, segs, color, o = {}) {
  const m = new THREE.Mesh(new THREE.RingGeometry(inner, 1, segs, 1, o.start ?? 0, o.len ?? Math.PI * 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.visible = false; m.renderOrder = 7; parent.add(m); return m;
}

/* ---------- build one T-rex (and its effects) for one Amy ---------- */
export function buildRex(gltf, plush) {
  const root = new THREE.Group(), body = new THREE.Group(), model = cloneSkinned(gltf.scene);
  root.add(body); body.add(model); model.scale.setScalar(SIZE);
  root.rotation.order = "YXZ";

  // materials: her plush fabric in her colour (paint), a lighter belly, darker spikes, glossy black eyes
  const fab = rough => { const m = plush.clone(); if (rough) m.roughness = rough; m.side = THREE.FrontSide; return m };
  const mats = { skin: fab(), belly: fab(.8), spike: fab(), brow: new THREE.MeshStandardMaterial({ roughness: .6 }),
    eye: new THREE.MeshPhysicalMaterial({ color: "#0E0A12", roughness: .12, clearcoat: 1, clearcoatRoughness: .04 }) };
  let eyeMesh = null, skinMesh = null;
  model.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;                                  // skinned: its bounds move with the bones
    const n = o.material.name;
    if (n === "eyes") o.material = mats.skin;                 // (the source file calls the body "eyes")
    else if (n === "bely") o.material = mats.belly;
    else if (n === "spike") o.material = mats.spike;
    else if (n === "Material.001") { o.material = mats.eye; eyeMesh = o }
    if (n === "eyes") skinMesh = o;
    else { o.material = o.material.clone(); o.material.roughness = n === "RexTeeth" ? .35 : .55 }
  });

  const B = {}, rest = {};
  model.traverse(o => { if (o.isBone) { B[o.name] = o; rest[o.name] = o.quaternion.clone() } });

  // eyes: a catchlight in each (so they look alive) and an angry brow over each, riding on the head bone
  model.updateMatrixWorld(true);
  if (eyeMesh && B.head) {
    const pos = eyeMesh.geometry.attributes.position, sides = [[V(), 0, V(1e9, 1e9, 1e9), V(-1e9, -1e9, -1e9)], [V(), 0, V(1e9, 1e9, 1e9), V(-1e9, -1e9, -1e9)]];
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(eyeMesh.matrixWorld);
      const s = sides[_v.z > 0 ? 0 : 1]; s[0].add(_v); s[1]++; s[2].min(_v); s[3].max(_v);
    }
    const shine = new THREE.MeshBasicMaterial({ color: 0xffffff }), brow = mats.brow, hs = B.head.getWorldScale(V()).x;   // (sizes below are in world units)
    const ball = new THREE.SphereGeometry(1, 16, 12), cap = new THREE.CapsuleGeometry(1, 4, 4, 10);
    for (const [sum, n, lo, hi] of sides) {
      if (!n) continue;
      const c = sum.divideScalar(n), r = Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) / 2, out = Math.sign(c.z) || 1;
      const add = (m, p) => { m.position.copy(B.head.worldToLocal(p.clone())); B.head.add(m); return m };
      // catchlight: up, forward (toward the snout, -x) and out, on the eye's surface
      const cl1 = new THREE.Mesh(ball, shine); cl1.scale.setScalar(r * .3 / hs);
      add(cl1, c.clone().add(V(-r * .35, r * .45, out * r * .75)));
      const cl2 = new THREE.Mesh(ball, shine); cl2.scale.setScalar(r * .14 / hs);
      add(cl2, c.clone().add(V(r * .25, -r * .25, out * r * .9)));
      // angry brow: a flat dark bar lying on the head just above the eye, low at the snout end, high at the back
      const want = c.clone().add(V(-r * .15, r * 1.45, 0)), ray = new THREE.Raycaster(want.clone().add(V(0, r, out * r * 6)), V(0, -r, -out * r * 6).normalize());
      const hit = skinMesh && ray.intersectObject(skinMesh, false)[0];
      const nrm = hit?.face ? hit.face.normal.clone().transformDirection(skinMesh.matrixWorld) : V(0, .3, out).normalize();
      const along = V(1, 1.05, 0).normalize(), zA = nrm.clone().sub(along.clone().multiplyScalar(nrm.dot(along))).normalize(), xA = along.clone().cross(zA);
      const b = new THREE.Mesh(cap, brow); b.scale.set(r * .34 / hs, r * .45 / hs, r * .15 / hs);   // capsule: 2 wide, 6 long, 2 deep
      add(b, (hit ? hit.point : want).clone().addScaledVector(nrm, r * .1));
      const wq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, along, zA));
      b.quaternion.copy(B.head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq));
    }
  }

  // effects live in world space (the caller keeps fx at the origin) so they don't turn or scale with the T-rex
  const fx = new THREE.Group();
  const E = {
    smoke: sprites(fx, 22, puffTex()),
    streaks: sprites(fx, 26, streakTex(), { color: "#FF8A2A" }),
    dust: sprites(fx, 26, puffTex()),
    stars: sprites(fx, 4, starTex()),
    charge: points(fx, 46, .3),
    sparks: points(fx, 70, .5),
    shock: ring(fx, .88, 72, "#FF9A2E"),
    shock2: ring(fx, .95, 72, "#FFD23F"),
    waves: Array.from({ length: 5 }, () => ring(fx, .86, 28, "#FF8A3D", { start: -.85, len: 1.7 })),
    glow: new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#FF9B40", transparent: true, depthWrite: false, toneMapped: false })),
    floor: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex(), color: "#FF8A2A", transparent: true, depthWrite: false, toneMapped: false })),
  };
  E.glow.visible = false; E.glow.renderOrder = 4; fx.add(E.glow);             // behind the smoke
  E.floor.visible = false; E.floor.renderOrder = 4; E.floor.rotation.x = -Math.PI / 2; fx.add(E.floor);   // a hot spot on the ground under her
  E.shock.rotation.x = E.shock2.rotation.x = -Math.PI / 2;
  E.dust.forEach(d => d.material.color.set("#E4D8C6"));

  root.visible = false; fx.visible = false;
  const R = { root, body, model, fx, B, rest, mats, E, face: .55, dir: 1, x: 0, amyTop: 2.2 };
  paint(R, plush); return R;
}
const CREAM = new THREE.Color("#FFF6DC");
/* her colour on the T-rex: skin as hers, belly much lighter, spikes and brows darker */
export function paint(R, plush) {
  const col = plush.color, hsl = col.getHSL({}), M = R.mats;
  const set = (m, c) => { m.color.copy(c); if (m.sheenColor) m.sheenColor.copy(c).lerp(WHITE, .4) };
  set(M.skin, col); set(M.belly, col.clone().lerp(CREAM, .62));
  set(M.spike, new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.05), hsl.l * .55));
  M.brow.color.setHSL(hsl.h, Math.min(1, hsl.s * .9), hsl.l * .2);
  R.hex = col.getHexString();
}
/* get ready for a new rage: where Amy stands, which way to face (tail toward the middle of the screen) */
export function startRex(R, x, amyTop) {
  R.face = x > .6 ? Math.PI - .55 : .55; R.dir = x > .6 ? -1 : 1; R.x = x; R.amyTop = amyTop;
  R.fired = {}; R.lastLand = null; R.shockAt = null; R.waveAt = R.swirlAt = -9;
  for (const list of [R.E.smoke, R.E.dust, R.E.waves]) for (const o of list) { o.userData = {}; o.visible = false }
  R.root.scale.setScalar(.001);
}

/* ---------- poses ---------- */
/* Rotations are in each bone's own axes, as in Blender: x pitches (head +x = nose up, jaw -x = open,
   arm/leg +x = raise), z swings sideways. */
const P0 = () => ({ spine: [0, 0], neck: [0, 0], head: [0, 0], jaw: 0, armL: [0, 0], armR: [0, 0], legL: 0, legR: 0,
  tailX: 0, tailZ: 0, wag: 0, wagF: 6, y: 0, lean: 0, roll: 0, turn: 0, sq: 0 });
function roarPose(p, u, rt, k, up = .35) {          // k: how hard (0..1)
  const tr = Math.sin(rt * 38) * .04 * k;
  p.spine = [.18 * k, 0]; p.neck = [.16 * k, 0]; p.head = [up * k + tr, Math.sin(rt * 3) * .08];
  p.jaw = -(.12 + .66 * k) + Math.sin(rt * 46) * .04 * k;
  p.armL = [.5 + .7 * k + Math.sin(rt * 21) * .35 * k, Math.sin(rt * 17) * .25 * k];
  p.armR = [.5 + .7 * k + Math.sin(rt * 21 + 2.6) * .35 * k, Math.sin(rt * 17 + 2) * .25 * k];
  p.tailX = .22 * k; p.wag = .12; p.wagF = 9; p.lean = .1 * k; p.sq = -.03 * k;
}
function stompPose(p, u, rt, n, len) {               // n stomps, one every len seconds
  const i = Math.min(n - 1, Math.floor(u / len)), f = (u - i * len) / len, side = i % 2;
  const lift = f < .52 ? Math.sin(sm(f / .52) * Math.PI / 2) : f < .62 ? 1 - sm((f - .52) / .1) : 0;
  const land = f >= .62 ? decay(f - .62, 9) : 0;
  p[side ? "legR" : "legL"] = .85 * lift;
  p.y = .07 * lift - .1 * land; p.sq = .07 * land - .02 * lift; p.roll = (side ? -1 : 1) * .07 * lift;
  p.head = [.06 - .12 * land, (side ? -1 : 1) * .25]; p.neck = [.04, (side ? -1 : 1) * .1];
  p.jaw = -.12 - .35 * Math.abs(Math.sin(rt * 8));
  p.armL = [.45 + .25 * Math.sin(rt * 9), .15]; p.armR = [.45 + .25 * Math.sin(rt * 9 + 3), -.15];
  p.wag = .28; p.wagF = 7; p.tailZ = (side ? 1 : -1) * .22; p.tailX = .05;
  return { i, f };
}
function pose(R, p, rt) {
  const set = (name, x, z = 0) => { const b = R.B[name]; if (!b) return; _e.set(x, 0, z, "ZYX"); b.quaternion.copy(R.rest[name]).multiply(_q.setFromEuler(_e)) };
  set("spine", p.spine[0], p.spine[1]); set("neck", p.neck[0], p.neck[1]); set("head", p.head[0], p.head[1]);
  set("jaw", p.jaw); set("armL", p.armL[0], p.armL[1]); set("armR", p.armR[0], -p.armR[1]);
  set("legL", p.legL); set("legR", p.legR);
  for (let i = 1; i <= 4; i++) set("tail" + i, p.tailX * (i === 1 ? 1 : .5), p.tailZ * .5 + p.wag * Math.sin(rt * p.wagF - i * .75) * (.6 + i * .2));
  R.body.position.y = p.y; R.body.rotation.set(p.roll, 0, p.lean);
  R.body.scale.set(1 + p.sq * .5, 1 - p.sq, 1 + p.sq * .5);
}
const mix = (a, b, k) => {
  const o = {};
  for (const key in a) o[key] = Array.isArray(a[key]) ? a[key].map((v, i) => v + (b[key][i] - v) * k) : key === "wagF" ? b[key] : a[key] + (b[key] - a[key]) * k;
  const dt = ((a.turn - b.turn) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;   // the short way round
  o.turn = b.turn + dt * (1 - k);
  return o;
};

/* the pose for one phase at local time u, plus the moments things happen (stomps, landing, roars) */
function phasePose(R, name, u, rt, ev) {
  const p = P0(), d = R.dir;
  switch (name) {
    case "roar": {                                    // the reveal: mid-roar, arms flailing
      roarPose(p, u, rt, u < 1.45 ? 1 : 1 - sm((u - 1.45) / .35));
      p.turn = .12 * Math.sin(rt * 2.2) * d;
      if (u < 1.4) ev.shake = Math.max(ev.shake, .07 * (1 - u / 2)), ev.wave = true;
      break;
    }
    case "stomp": case "stomp2": {
      const n = name === "stomp" ? 4 : 2, len = name === "stomp" ? .45 : .6;
      const s = stompPose(p, u, rt, n, len);
      if (name === "stomp2") { p.turn = .45 * d; p.jaw = -.2 - .6 * Math.abs(Math.sin(rt * 6.5)) }
      if (s.f >= .62) ev.land = { id: name + s.i, side: s.i % 2, power: name === "stomp" ? .06 : .09 };
      break;
    }
    case "spin": {                                    // one fast turn, the tail dragging behind
      const k = sm(u / 1.0), vel = Math.sin(Math.PI * cl(u / 1.0));
      p.turn = Math.PI * 2 * (k * k * (3 - 2 * k) * .5 + k * .5) * d;
      p.tailZ = -.55 * vel * d; p.tailX = .15 * vel; p.wag = .05;
      p.armL = [.9, .3]; p.armR = [.9, .3]; p.jaw = -.45; p.head = [.12, .2 * vel * d]; p.lean = -.08 * vel; p.y = .1 * vel;
      if (vel > .4) ev.swirl = true;
      break;
    }
    case "roarCam": {                                 // turns to the camera, ducks, then roars right at you
      const wind = sm(u / .3), hit = u < .3 ? 0 : u < 1.35 ? 1 : 1 - sm((u - 1.35) / .25);
      p.turn = .85 * d * wind;
      if (u < .3) { p.head = [-.2 * wind, 0]; p.spine = [-.1 * wind, 0]; p.y = -.1 * wind; p.sq = .05 * wind; p.armL = p.armR = [.2, 0] }
      else { roarPose(p, u, rt, hit, .22); p.turn = .85 * d; if (hit > .5) ev.shake = Math.max(ev.shake, .1 * decay(u - .3, 1.3) + .03), ev.wave = true, ev.roar = "cam" }
      break;
    }
    case "jump": {                                    // crouch, leap, SLAM
      if (u < .3) { const k = sm(u / .3); p.y = -.16 * k; p.sq = .09 * k; p.head = [-.15 * k, 0]; p.armL = p.armR = [-.1 * k, 0]; p.tailX = -.1 * k; p.jaw = -.1 }
      else if (u < .78) {
        const f = (u - .3) / .48, h = 4 * f * (1 - f);
        p.y = .85 * h; p.sq = -.08 * Math.sin(Math.PI * f); p.legL = p.legR = .45 * Math.sin(Math.PI * f);
        p.armL = p.armR = [1.1, .2]; p.tailX = .3 * Math.sin(Math.PI * f); p.head = [.2, 0]; p.jaw = -.6;
      } else {
        const l = u - .78, k = decay(l, 7);
        p.y = -.14 * k; p.sq = .16 * k; p.head = [-.1 * k, 0]; p.jaw = -.3; p.armL = p.armR = [.6, .1]; p.tailX = -.05;
        ev.land = { id: "jump", side: 2, power: .16, big: true };
      }
      p.turn = .2 * d;
      break;
    }
    case "roarSky": {                                 // the last big one, straight up
      const k = u < .15 ? sm(u / .15) : u < .8 ? 1 : 1 - sm((u - .8) / .2);
      roarPose(p, u, rt, k, .6); p.turn = .2 * d;
      p.armL = [1.3 + Math.sin(rt * 22) * .3, .2]; p.armR = [1.3 + Math.sin(rt * 22 + 2.6) * .3, .2];
      if (k > .5) ev.shake = Math.max(ev.shake, .05), ev.wave = true;
      break;
    }
    case "pant": {                                    // out of steam
      p.spine = [-.12, 0]; p.neck = [-.1, 0]; p.head = [-.08, 0]; p.jaw = -.32 - .14 * Math.sin(rt * 15);
      p.armL = p.armR = [.05, 0]; p.tailX = -.12; p.wag = .04; p.wagF = 3; p.y = -.03 + .02 * Math.sin(rt * 15); p.turn = .2 * d;
      break;
    }
  }
  return p;
}

/* ---------- one frame ---------- */
/* rt: seconds since the tap, x: where Amy stands. Returns what the caller should do this frame. */
export function rexStep(R, rt, x) {
  const E = R.E, ev = { shake: 0 };
  R.x = x;
  const out = { amy: { show: true, scale: 1, sy: 1, jx: 0, jy: 0, rz: 0, glow: 0 }, rexShown: false, shake: 0, zoom: 0,
    light: 0, warm: 0, buzz: null, flash: 0, kick: 0, say: null, back: false, done: rt >= DONE };
  const once = key => (R.fired ||= {})[key] ? false : (R.fired[key] = true);
  const cy = 1.15;                                     // Amy's middle

  /* --- 1. charge: Amy shakes, swells and glows, sparks rush in --- */
  if (rt < BOOM) {
    const k = sm(rt / (BOOM - .12)), j = k * k;
    out.amy.scale = 1 + .3 * k;
    out.amy.jx = (Math.sin(rt * 71) * .6 + Math.sin(rt * 43) * .4) * .13 * j;
    out.amy.jy = Math.abs(Math.sin(rt * 59)) * .07 * j;
    out.amy.rz = Math.sin(rt * 53) * .11 * j;
    out.amy.glow = 1.3 * j * (.75 + .25 * Math.sin(rt * 30));
    if (rt > BOOM - .14) { const s = sm((rt - (BOOM - .14)) / .14); out.amy.sy = 1 - .2 * s; out.amy.scale *= 1 + .1 * s }   // squash right before the pop
    out.shake = .025 * j; out.warm = .5 * k;
    if (once("c1")) out.buzz = [18, 60, 18, 50, 22, 40, 26, 30, 30, 20, 40, 15, 60];
  }

  /* --- 2. BOOM --- */
  if (rt >= BOOM && once("boom")) { out.flash = 1; out.kick = 1; out.buzz = [260, 50, 160]; out.say = ["RAAAWR!", "mad"] }
  const bt = rt - BOOM;
  out.zoom += .07 * (bt >= 0 ? decay(bt, 5) : 0);
  out.light += bt >= 0 ? 2.4 * decay(bt, 6) : 0;
  out.shake = Math.max(out.shake, bt >= 0 ? .16 * decay(bt, 4) : 0);

  /* --- 3. the T-rex --- */
  const shown = rt >= BOOM && rt < BACK + .16;
  out.rexShown = shown; out.amy.show = rt < BOOM || rt >= BACK + .12;
  R.root.visible = shown; R.fx.visible = true;
  let p = P0();
  if (shown) {
    // which phase, and a short blend from the one before
    let i = PHASES.findIndex(([, a, b]) => rt >= a && rt < b); if (i < 0) i = rt < BOOM + .01 ? 0 : PHASES.length - 1;
    const [name, a, b] = PHASES[i], u = Math.min(rt, b) - a;
    p = phasePose(R, name, u, rt, ev);
    if (i > 0 && u < BLEND) { const [pn, pa, pb] = PHASES[i - 1]; p = mix(phasePose(R, pn, pb - pa - .001, rt, {}), p, sm(u / BLEND)) }
    pose(R, p, rt);
    const grow = backOut((bt - .1) / .3, 2.6), shrink = 1 - sm((rt - BACK) / .16);
    R.root.scale.setScalar(Math.max(.001, Math.min(grow, shrink))); out.rexScale = R.root.scale.x;
    R.root.position.set(x, 0, 0);
    R.root.rotation.y = R.face + p.turn;
    out.shake = Math.max(out.shake, ev.shake); out.warm = Math.max(out.warm, ev.wave ? .35 : .15);
    if (ev.roar === "cam" && once("roarCam")) { out.say = ["RAAAAWR!!", "mad"]; out.buzz = [400]; out.kick = .6 }
    if (name === "roarSky" && once("roarSky")) { out.buzz = [120, 40, 220] }
  }

  /* --- roar sound waves: arcs leaving the mouth --- */
  const head = R.B.head;
  if (shown && ev.wave && head && rt - (R.waveAt ?? -9) > .2) {
    R.waveAt = rt; const w = E.waves[(R.waveN = ((R.waveN || 0) + 1) % E.waves.length)];
    const jaw = R.B.jaw; head.updateWorldMatrix(true, true);
    const hf = V(0, 1, 0).transformDirection(head.matrixWorld), jf = V(0, 1, 0).transformDirection(jaw.matrixWorld);   // bones point along their length
    const from = head.localToWorld(V(0, .3, 0)).add(jaw.localToWorld(V(0, .26, 0))).multiplyScalar(.5);   // between snout and chin
    w.userData = { t0: rt, from, dir: hf.add(jf).normalize() };
  }
  for (const w of E.waves) {
    const a = rt - (w.userData.t0 ?? -9), on = shown && a >= 0 && a < .55; w.visible = on; if (!on) continue;
    const s = .25 + .8 * sm(a / .55);
    const d = w.userData.dir;                       // on screen, the arc's middle points where the mouth points
    w.position.copy(w.userData.from).addScaledVector(d, .05 + .9 * a); w.position.z += .3;
    w.rotation.set(0, 0, Math.atan2(d.y, d.x));
    w.scale.set(s * .8, s, 1); w.material.opacity = .8 * (1 - sm(a / .55));
  }

  /* --- landings: dust, a ground ring, a jolt --- */
  if (ev.land && R.lastLand !== ev.land.id) {
    R.lastLand = ev.land.id;
    out.shake = Math.max(out.shake, ev.land.power); out.buzz = ev.land.big ? [90, 30, 200] : [45];
    if (ev.land.big) { out.kick = .8; out.light = Math.max(out.light, 1.2) }
    R.shockAt = rt; R.shockR = ev.land.big ? 2.3 : 1;
    const leg = ev.land.side === 2 ? null : R.B[ev.land.side ? "legR" : "legL"];
    const at = leg ? leg.getWorldPosition(V()) : V(x, 0, 0); at.y = .05;
    if (leg) at.x -= Math.cos(R.root.rotation.y) * .35, at.z += Math.sin(R.root.rotation.y) * .35;   // toward the toes
    R.shockP = at.clone();
    const n = ev.land.big ? 14 : 7, base = (R.dustN = ((R.dustN || 0) + n) % E.dust.length);
    for (let k = 0; k < n; k++) {
      const d = E.dust[(base + k) % E.dust.length], ang = (k / n) * Math.PI * 2 + rnd(rt + k) * .6;
      d.userData = { t0: rt, p: at.clone(), v: V(Math.cos(ang), 0, Math.sin(ang) * .7).multiplyScalar(ev.land.big ? 2.2 : 1.2), life: ev.land.big ? .85 : .65, s: ev.land.big ? .95 : .8 };
    }
  }
  if (ev.swirl && rt - (R.swirlAt ?? -9) > .07) {
    R.swirlAt = rt; const d = E.dust[(R.dustN = ((R.dustN || 0) + 1) % E.dust.length)], ang = rt * 9;
    d.userData = { t0: rt, p: V(x + Math.cos(ang) * 1.1, .08, Math.sin(ang) * .8), v: V(-Math.sin(ang), .4, Math.cos(ang)).multiplyScalar(1.2), life: .6, s: .55 };
  }
  for (const d of E.dust) {
    const u = d.userData, a = rt - (u.t0 ?? -9), on = a >= 0 && a < (u.life || 0); d.visible = on; if (!on) continue;
    const f = a / u.life;
    d.position.copy(u.p).addScaledVector(u.v, (1 - (1 - f) ** 2) * u.life * .7); d.position.y += .25 * f;
    d.scale.setScalar(u.s * (.45 + .8 * sm(f * 1.5))); d.material.opacity = .95 * (1 - sm((f - .2) / .8)); d.material.rotation = a * 1.5;
  }

  /* --- smoke: the big cloud at the BOOM, a smaller one going back --- */
  const puff = (t0, big) => E.smoke.forEach((s, k) => {
    const ang = (k / E.smoke.length) * Math.PI * 2 + rnd(k) * .5, up = rnd(k + 7);
    const rr = (big ? .45 : .3) * Math.sqrt(rnd(k + 13)), lo = rnd(k + 17) < .4;      // some hug the ground, the rest billow
    s.userData = { t0, p: V(x + Math.cos(ang) * rr, lo ? .35 : cy + (up - .4) * (big ? 1.4 : 1), Math.sin(ang) * rr * .6 + .2),
      v: V(Math.cos(ang) * (.7 + .45 * rnd(k + 3)), lo ? .1 : (up - .3) * .9, Math.sin(ang) * .4).multiplyScalar(big ? 1.75 : 1.1),
      s: (big ? 1.2 : .85) * (.75 + .45 * rnd(k + 11)), life: (big ? .7 : .6) + .3 * rnd(k + 5), spin: (rnd(k + 2) - .5) * 2 };
  });
  if (rt >= BOOM && once("smoke1")) puff(BOOM, true);
  if (rt >= BACK && once("smoke2")) puff(BACK, false);
  for (const s of E.smoke) {
    const u = s.userData, a = rt - (u.t0 ?? -9), on = a >= 0 && a < (u.life || 0); s.visible = on; if (!on) continue;
    const f = a / u.life, e = 1 - (1 - cl(f * 1.25)) ** 3, pop = backOut(a / .1, 1.5);
    s.position.copy(u.p).addScaledVector(u.v, e * .75); s.position.y += .25 * f;
    s.scale.setScalar(u.s * (.35 + .65 * pop) * (1 + .3 * e) * (1 - .5 * sm((f - .45) / .55)) + .001);
    s.material.opacity = 1 - sm((f - .35) / .65); s.material.rotation = u.spin * a;
  }

  /* --- shockwave rings on the ground at the BOOM (and the jump's landing) --- */
  const ringAt = (m, a, len, maxR, op) => { const on = a >= 0 && a < len; m.visible = on; if (on) { const s = .2 + maxR * (1 - (1 - a / len) ** 3); m.scale.set(s, s, s); m.material.opacity = op * (1 - sm(a / len)) } return on };
  const sa = rt - (R.shockAt ?? BOOM), big = R.shockAt == null;
  const sp = big ? V(x, 0, 0) : R.shockP, sl = big ? 1 : R.shockR > 2 ? 1 : .7;
  if (ringAt(E.shock, sa, .6 * sl, big ? 2.5 : R.shockR, .95)) E.shock.position.set(sp.x, .03, sp.z);
  if (ringAt(E.shock2, sa - .07, .55 * sl, big ? 2.1 : R.shockR * .8, .75)) E.shock2.position.set(sp.x, .04, sp.z);

  /* --- energy: sparks rushing in while charging, flying out at the BOOM --- */
  {
    const P = E.charge, pos = P.geometry.attributes.position, colr = P.geometry.attributes.color, n = pos.count;
    P.visible = rt < BOOM + .05;
    if (P.visible) {
      for (let k = 0; k < n; k++) {
        const t0 = rnd(k) * (BOOM - .45), f = (rt - t0) / .45, a0 = rnd(k + 9) * Math.PI * 2, yy = (rnd(k + 4) - .3) * 2.2;
        if (f < 0 || f > 1) { pos.setXYZ(k, 0, -99, 0); continue }
        const r = 2.4 * (1 - f) ** 1.4, ang = a0 + f * 2.2;
        pos.setXYZ(k, x + Math.cos(ang) * r, cy + yy * (1 - f), Math.sin(ang) * r * .6);
        const br = sm(f * 3) * (1 - sm((f - .85) / .15)), hot = rnd(k + 2) > .5; colr.setXYZW(k, 1, hot ? .55 : .82, hot ? .12 : .2, br);
      }
      pos.needsUpdate = colr.needsUpdate = true;
    }
    const S = E.sparks, sp = S.geometry.attributes.position, sc = S.geometry.attributes.color;
    S.visible = bt >= 0 && bt < 1.1;
    if (S.visible) {
      for (let k = 0; k < sp.count; k++) {
        const th = rnd(k + 1) * Math.PI * 2, ph = (rnd(k + 2) - .35) * 1.6, sp0 = 2.6 + 3 * rnd(k + 3), life = .5 + .45 * rnd(k + 6), f = bt / life;
        if (f > 1) { sp.setXYZ(k, 0, -99, 0); continue }
        const tt = bt * (1 - .35 * f);
        sp.setXYZ(k, x + Math.cos(th) * Math.cos(ph) * sp0 * tt, cy + Math.sin(ph) * sp0 * tt - 4.5 * bt * bt, Math.sin(th) * Math.cos(ph) * sp0 * tt * .6);
        sc.setXYZW(k, 1, .45 + .4 * rnd(k), .1, 1 - sm(f));
      }
      sp.needsUpdate = sc.needsUpdate = true;
    }
    E.streaks.forEach((s, k) => {                     // speed lines rushing in at her, faster and faster
      const t0 = .1 + Math.sqrt(rnd(k + 21)) * (BOOM - .36), f = (rt - t0) / .26, on = rt < BOOM && f >= 0 && f < 1; s.visible = on; if (!on) return;
      const ang = rnd(k + 23) * Math.PI * 2, r = 2.5 - 1.8 * sm(f);
      s.position.set(x + Math.cos(ang) * r, cy + Math.sin(ang) * r * .85, .9);
      s.material.rotation = ang + Math.PI;           // its bright end points at her
      s.scale.set(.9 + .6 * rnd(k + 25), .24, 1); s.material.opacity = Math.sin(Math.PI * f);
    });
    E.floor.visible = rt > .1 && bt < .35;            // the ground under her glows hot
    if (E.floor.visible) {
      const g = bt < 0 ? sm(rt / BOOM) : 1 - sm(bt / .35);
      E.floor.position.set(x, .02, 0); E.floor.scale.set(3.6 * (.55 + .45 * g), 2.3 * (.55 + .45 * g), 1); E.floor.material.opacity = .85 * g * (.85 + .15 * Math.sin(rt * 25));
    }
    E.glow.visible = rt > .3 && bt < .5;              // a hot glow around her as she's about to pop
    if (E.glow.visible) {
      const g = bt < 0 ? sm((rt - .3) / (BOOM - .3)) : 1 - sm(bt / .5);
      E.glow.position.set(x, cy, -.6); E.glow.scale.setScalar(2.2 + 2.2 * g + (bt >= 0 ? 1.2 * sm(bt / .5) : 0)); E.glow.material.opacity = .75 * g;
    }
  }

  /* --- 4. back to Amy: dizzy stars, a blush, an apology --- */
  if (rt >= BACK + .12) {
    const a = rt - (BACK + .12);
    if (once("back")) { out.back = true; out.buzz = [30, 40, 30] }
    out.amy.scale = .55 + .45 * backOut(a / .35, 3);
    E.stars.forEach((s, k) => {
      const on = a < DONE - BACK - .2; s.visible = on; if (!on) return;
      const ang = a * 5.5 + k * Math.PI / 2, fade = sm(a / .2) * (1 - sm((a - 1.3) / .3));
      s.position.set(x + Math.cos(ang) * .6, R.amyTop + .15 + Math.sin(ang * 2) * .05, Math.sin(ang) * .4);
      s.scale.setScalar(.32 * fade + .001); s.material.opacity = fade; s.material.rotation = -ang;
    });
  } else E.stars.forEach(s => s.visible = false);
  if (out.done) { R.root.visible = false; R.fx.visible = false }
  return out;
}
