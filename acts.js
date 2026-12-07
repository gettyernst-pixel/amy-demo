/* What the Amys do on the ticket screen, depending on the night they got (pose "do_<name>" on <amy-mascot>).
   Each activity builds its props once, then acts every frame: arms, body, head, feet, tail, eyes, props, effects.

   Frames: props live in `root`, which follows where Amy stands and faces (x = her left when she faces you, y up,
   z towards you) but not her hops or leans. Instruments she holds against her body hang on her spine instead,
   so they move with her.
   arm(el, st, "main"|"off", forward, out): forward swings the arm to the front, out raises it to the side; arms ease
   towards their target (and from the last activity into the next). "main" is her right arm, or her left when
   el.actMirror is set (the Amy on the right of a pair mirrors, so props end up on the outside). MS: side of the main arm.
   bend(el, bone, x, y, z): acting on top of her clip. spine: x leans forward, z leans to her right, y twists.
   head: x nods down, y turns to her left, z tilts to her right. legL/legR: x lifts the foot. tail1..: y wags.  */
import * as THREE from "three";
import { mergeGeometries } from "./vendor/addons/utils/BufferGeometryUtils.js";

const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x) }, easeOut = x => 1 - Math.pow(1 - clamp(x), 3), easeIn = x => Math.pow(clamp(x), 3);
const backOut = x => { x = clamp(x); const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2) };
const pulse = (t, period, decay = 7) => Math.exp(-decay * (((t % period) + period) % period));   // 1 on the beat, then fades
const frac = x => x - Math.floor(x);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0), V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------- materials ---------- */
/* Materials are shared (one per look), all the same cheap kind, so starting an activity never compiles new shaders.
   Pass { own: true } for a material whose colour changes while it plays (a buzzer that flashes). */
const MATS = {};
function mat(o) {
  const own = o.own; delete o.own; delete o.clearcoat; delete o.clearcoatRoughness; delete o.transmission; delete o.thickness;
  if (own) return new THREE.MeshStandardMaterial(o);
  const key = JSON.stringify(o, (k, v) => v && v.isTexture ? v.uuid : v);
  return MATS[key] ??= new THREE.MeshStandardMaterial(o);
}
const std = (color, o = {}) => mat({ color, roughness: .55, metalness: 0, ...o });
const gloss = (color, o = {}) => mat({ color, roughness: .26, metalness: 0, ...o });
const metal = (color, roughness = .22, o = {}) => mat({ color, metalness: 1, roughness, ...o });
const TEX = {};
function canvasTex(key, w, h, draw) {
  if (TEX[key]) return TEX[key];
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return TEX[key] = t;
}
const woodTex = (base, dark, key) => canvasTex("wood" + key, 64, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) { g.strokeStyle = dark; g.globalAlpha = .12 + .14 * ((i * 37) % 7) / 7; g.lineWidth = 1 + (i % 3);
    g.beginPath(); const x = (i * 23) % w; g.moveTo(x, 0); g.bezierCurveTo(x + 6, h * .3, x - 6, h * .6, x + 3, h); g.stroke() }
});
const wood = (base = "#B7793F", dark = "#5E3A1A") => std("#ffffff", { map: woodTex(base, dark, base), roughness: .62 });

/* ---------- shapes ---------- */
const mesh = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); if (s) m.scale.set(...s); return m };
function extrude(shape, depth, bevel = .015, seg = 3, curve = 24) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: seg, curveSegments: curve });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
}
function lumpy(geo, amount, seed = 1) {                                  // a little irregularity (sauce, meatballs)
  const p = geo.attributes.position, v = V3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = Math.sin(v.x * 23 + seed) * Math.sin(v.y * 19 + seed * 2) * Math.sin(v.z * 17 + seed * 3);
    v.multiplyScalar(1 + amount * n); p.setXYZ(i, v.x, v.y, v.z) }
  geo.computeVertexNormals(); return geo;
}
/* Merge the fixed pieces of a prop into one mesh per material (far fewer things to draw). keep: pieces that move or change. */
function bake(group, keep = new Set()) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), byMat = new Map(), drop = [];
  group.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material) || keep.has(o)) return;
    for (let q = o.parent; q && q !== group; q = q.parent) if (keep.has(q)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(g); drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const [m, gs] of byMat) { const merged = mergeGeometries(gs, false); if (merged) group.add(new THREE.Mesh(merged, m)) }
  return group;
}
const TEMPLATES = {}, GEO = {};
const reuse = (key, build) => (TEMPLATES[key] ??= bake(build())).clone();     // built and merged once per page, then copied
function taper(r0, r1, len, seg = 12) { return new THREE.CylinderGeometry(r1, r0, len, seg).translate(0, len / 2, 0) }   // along +y from 0 to len
function point(obj, from, to) { obj.position.copy(from); obj.quaternion.setFromUnitVectors(UP, V3().subVectors(to, from).normalize()) }
function hold(obj, hand, tipAt, len) { const d = V3().subVectors(tipAt, hand).normalize(); obj.position.copy(tipAt).addScaledVector(d, -len); obj.quaternion.setFromUnitVectors(UP, d) }
function stretch(obj, from, to) { point(obj, from, to); obj.scale.set(1, from.distanceTo(to), 1) }
function orient(obj, yDir, zHint) {
  const y = yDir.clone().normalize(), x = V3().crossVectors(y, zHint).normalize(), z = V3().crossVectors(x, y);
  obj.quaternion.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

/* ---------- acting helpers ---------- */
const MSign = el => el.actMirror ? 1 : -1;
const BODY = ["root", "hips", "spine", "head", "legL", "legR", "tail1", "tail2", "tail3", "tail4", "tail5", "tail6", "armL", "armR"];
/* called by amy3d.js every frame before step(): time, blend-in, props popping in. Her bones are noted as her clip left
   them, and put back by finish() after the frame is drawn, so acting never piles up from frame to frame. */
export function prepare(el, st, time, dt) {
  st.dt = dt; st.t = time; st.w = smooth(time / .6);
  const snap = st._snap ??= {};
  for (const n of BODY) { const b = el._bones?.[n]; if (b) (snap[n] ??= new THREE.Quaternion()).copy(b.quaternion) }
  for (const p of st._pops || []) { const k = backOut((time - p.at) / .45); p.o.scale.copy(p.s).multiplyScalar(Math.max(.001, k)); p.o.visible = time >= p.at }
}
export function finish(el, st) { for (const n in st._snap || {}) el._bones[n]?.quaternion.copy(st._snap[n]) }
function pop(st, o, at = 0) { (st._pops ??= []).push({ o, at, s: o.scale.clone() }); o.visible = false; return o }
function arm(el, st, which, fwd, out, twist = 0) {
  const right = (which === "main") !== !!el.actMirror, bone = right ? el._armR : el._armL, rest = el._armRest?.[right ? 1 : 0];
  if (!bone || !rest) return;
  _q.copy(rest).multiply(_q2.setFromEuler(_e.set(-fwd, twist, right ? out : -out)));
  const S = el._actArm ??= {}, k = right ? "R" : "L", cur = S[k] ??= bone.quaternion.clone();
  cur.slerp(_q, st.dt ? 1 - Math.exp(-st.dt * (st.w < 1 ? 7 : 32)) : 1);   // eases in, then follows closely
  bone.quaternion.copy(cur);
}
function bend(el, name, x, y, z, w = 1) { const b = el._bones?.[name]; if (b) b.quaternion.multiply(_q2.setFromEuler(_e.set(x * w, y * w, z * w))) }
function wag(el, t, amp, period, w = 1) { for (let i = 1; i <= 4; i++) bend(el, "tail" + i, 0, amp * Math.sin(t * TAU / period - i * .55) * (1 - i * .12), 0, w) }
function feet(el, t, period, amp = .3, w = 1, alt = true) {                // tapping on the beat
  const a = pulse(t, period, 9), b = pulse(t + (alt ? period / 2 : 0), period, 9);
  bend(el, "legL", amp * a, 0, 0, w); bend(el, "legR", amp * (alt ? b : 0), 0, 0, w);
}
function tip(el, which, root, along = .6, out = V3()) {
  const right = (which === "main") !== !!el.actMirror, bone = right ? el._armR : el._armL;
  bone.updateWorldMatrix(true, false); root.updateMatrixWorld();
  return root.worldToLocal(bone.localToWorld(out.set(0, along, 0)));
}
function mouth(el, root, out = V3()) {                                  // just under her visor, in root coordinates
  const v = el._visor; out.set((v.min.x + v.max.x) / 2, v.min.y - .02, v.max.z - .12);
  el._wrap.updateMatrixWorld(true); root.updateMatrixWorld();
  return root.worldToLocal(el._wrap.localToWorld(out));
}
function onSpine(el, root, obj, st) { el._wrap.updateMatrixWorld(true); root.updateMatrixWorld(); root.add(obj); obj.updateMatrixWorld(); el._bones.spine.attach(obj); (st._attached ??= []).push(obj); return obj }
const toRoot = (root, obj, p) => { obj.updateWorldMatrix(true, false); root.updateMatrixWorld(); return root.worldToLocal(obj.localToWorld(p.clone())) };
const say = (el, every, lines, t, st, offset = 0) => {
  const slot = Math.floor((t + offset + (el.actIndex || 0) * every * .5) / every);
  if (slot > 0 && slot !== st.said) { st.said = slot; if ((slot + (el.actIndex || 0)) % 2 === 0) el._say?.(lines[slot % lines.length], "") }
};

/* ---------- effects: 3D music notes, comic "HA!", sparkles, soft orbs, bubbles ---------- */
const NOTE_COLS = ["#FFD84D", "#FF7AB6", "#7CCBFF", "#B9A3FF", "#7EE0B5"];
function noteMesh(c) {
  const g = new THREE.Group(), m = gloss(c, { roughness: .25 });
  g.add(mesh(new THREE.SphereGeometry(.075, 18, 12), m, [0, 0, 0], [0, 0, -.4], [1.3, .95, .65]));
  g.add(mesh(new THREE.CylinderGeometry(.013, .013, .27, 8), m, [.085, .13, 0]));
  const f = new THREE.Shape(); f.moveTo(0, 0); f.bezierCurveTo(.05, -.02, .1, -.06, .08, -.14); f.bezierCurveTo(.07, -.08, .04, -.06, 0, -.05);
  g.add(mesh(extrude(f, .02, .006, 2), m, [.085, .27, 0]));
  return g;
}
function burst(root, make, n, life = 1.7) {
  const pool = Array.from({ length: n }, (_, i) => { const o = make(i); o.visible = false; root.add(o); return { o, born: -99, p: V3(), v: V3(), spin: 0, s: o.scale.clone() } });
  let i = 0, last = -99;
  return {
    emit(t, p, v, spin = 0) { const q = pool[i++ % n]; q.born = t; q.p.copy(p); q.v.copy(v); q.spin = spin; last = t },
    every(t, period, p, v, spin) { if (p && t - last >= period) this.emit(t, p, v, spin) },
    step(t) {
      for (const q of pool) { const a = t - q.born; q.o.visible = a >= 0 && a < life; if (!q.o.visible) continue;
        const k = backOut(a / .28) * (1 - smooth((a - life + .35) / .35));
        q.o.scale.copy(q.s).multiplyScalar(Math.max(.001, k));
        q.o.position.set(q.p.x + q.v.x * a + .06 * Math.sin(a * 5 + q.spin * 3), q.p.y + q.v.y * a, q.p.z + q.v.z * a);
        q.o.rotation.set(0, 0, q.spin * a + .25 * Math.sin(a * 4));
        if (q.o.isSprite) q.o.material.opacity = 1 - smooth((a - life + .4) / .4) }
    },
  };
}
const notes = root => burst(root, i => reuse("note" + i % NOTE_COLS.length, () => noteMesh(NOTE_COLS[i % NOTE_COLS.length])), 8, 1.9);
function comic(root, text = "HA!", fill = "#FFE14D") {
  const tex = canvasTex("comic" + text + fill, 256, 128, (g, w, h) => {
    g.font = "900 82px 'Bricolage Grotesque', 'Arial Black', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineJoin = "round"; g.lineWidth = 18; g.strokeStyle = "#2A1A3A"; g.strokeText(text, w / 2, h / 2 + 4);
    g.fillStyle = fill; g.fillText(text, w / 2, h / 2 + 4);
  });
  return burst(root, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(1.25, .62, 1); return s }, 6, 1.3);
}
function starShape(r = .1) { const s = new THREE.Shape(); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, rr = i % 2 ? r * .38 : r; s[i ? "lineTo" : "moveTo"](Math.sin(a) * rr, Math.cos(a) * rr) } s.closePath(); return s }
const sparkles = (root, c = "#FFE58A") => burst(root, () => reuse("spark" + c, () => { const g = new THREE.Group(); g.add(mesh(extrude(starShape(.09), .02, .008, 1, 4), std(c, { emissive: c, emissiveIntensity: .6, roughness: .3 }))); return g }), 10, .9);

/* Getting ready ahead of time, so an activity never stutters when it starts:
   prebuild() builds every prop once (in spare moments after the app loads), which also collects every material;
   warmUp() is a tiny copy of each of those materials for an Amy to compile while she loads. */
let PREBUILT = false;
const later = f => window.requestIdleCallback ? requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 80);
/* When an activity ends: free what was made just for it (the painting's canvas, glowing materials, little effects),
   never the shapes, materials and textures every Amy shares (they stay ready, so the next start is instant). */
export function release(root, st) {
  const geos = new Set(Object.values(GEO)), mats = new Set(Object.values(MATS)), texs = new Set(Object.values(TEX));
  for (const t of Object.values(TEMPLATES)) t.traverse(o => { if (o.geometry) geos.add(o.geometry) });
  for (const r of [root, ...(st?._attached || [])]) r.traverse(o => {
    if (o.geometry && !o.isSprite && !geos.has(o.geometry)) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) if (!mats.has(m)) { if (m.map && !texs.has(m.map)) m.map.dispose(); m.dispose() }
  });
  if (st?.tex && !texs.has(st.tex)) st.tex.dispose();
}
export function prebuild() {
  if (PREBUILT) return; PREBUILT = true;
  const jobs = []; for (const name in ACTS) for (const i of name === "clap" ? [0, 1] : [0]) jobs.push([name, i]);
  const next = () => {
    const job = jobs.shift(); if (!job) return;
    try {
      const el = { _visor: new THREE.Box3(V3(-.72, 1.46, .18), V3(.72, 2.5, .92)), _wrap: new THREE.Object3D(), _bones: { spine: new THREE.Object3D() }, actIndex: job[1], actMirror: false };
      el._wrap.add(el._bones.spine); ACTS[job[0]].build(new THREE.Group(), el, {});
    } catch (e) {}
    later(next);
  };
  later(next);
}
export function warmUp() {
  const g = new THREE.Group(), geo = new THREE.BoxGeometry(.001, .001, .001);
  for (const m of Object.values(MATS)) g.add(new THREE.Mesh(geo, m));
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: woodTex("#B7793F", "#5E3A1A", "#B7793F"), transparent: true, depthWrite: false })); sp.scale.setScalar(.001); g.add(sp);
  return g;
}

/* =====================================================================
   The activities
   ===================================================================== */
export const ACTS = {

  /* ---------- classical: violin under the chin, long bow strokes, swaying, a flourish every phrase ---------- */
  violin: {
    build(root, el, st) {
      const MS = MSign(el), body = gloss("#B5531D", { roughness: .3, clearcoatRoughness: .08 }), ebony = gloss("#151014", { roughness: .25 });
      const v = reuse("violin", () => { const v = new THREE.Group();
      const out = new THREE.Shape(), half = y => Math.max(.21 * Math.sqrt(Math.max(0, 1 - ((y + .13) / .17) ** 2)), .165 * Math.sqrt(Math.max(0, 1 - ((y - .15) / .15) ** 2)));
      out.moveTo(0, -.3); for (let i = 1; i < 40; i++) { const y = -.3 + .6 * i / 40; out.lineTo(half(y), y) } out.lineTo(0, .3);
      for (let i = 39; i > 0; i--) { const y = -.3 + .6 * i / 40; out.lineTo(-half(y), y) } out.closePath();
      v.add(mesh(extrude(out, .06, .022, 4, 48), body));
      for (const x of [-.075, .075]) v.add(mesh(new THREE.CapsuleGeometry(.007, .09, 4, 8), std("#1A0E08"), [x, -.01, .052], [0, 0, x > 0 ? .25 : -.25]));   // f-holes
      v.add(mesh(new THREE.BoxGeometry(.05, .52, .02), ebony, [0, .3, .068]));                     // fingerboard
      v.add(mesh(new THREE.BoxGeometry(.038, .26, .04), body, [0, .5, .03]));                       // neck
      v.add(mesh(new THREE.BoxGeometry(.04, .13, .05), body, [0, .66, .03]));                       // pegbox
      v.add(mesh(new THREE.TorusGeometry(.03, .014, 8, 20), body, [0, .75, .03], [0, Math.PI / 2, 0]));   // scroll
      for (const [y, s] of [[.62, 1], [.66, -1], [.68, 1], [.72, -1]]) v.add(mesh(new THREE.CylinderGeometry(.008, .01, .07, 8), ebony, [s * .04, y, .03], [0, 0, Math.PI / 2]));
      v.add(mesh(new THREE.BoxGeometry(.09, .018, .035), std("#E9CFA6"), [0, -.06, .07]));          // bridge
      v.add(mesh(new THREE.BoxGeometry(.06, .13, .02), ebony, [0, -.21, .062]));                   // tailpiece
      v.add(mesh(new THREE.SphereGeometry(.06, 14, 10), ebony, [.08, -.25, .055], [0, 0, 0], [1, .8, .35]));   // chinrest
      const steel = metal("#E8ECF2", .2);
      for (const x of [-.015, -.005, .005, .015]) v.add(mesh(new THREE.CylinderGeometry(.0028, .0028, .86, 4), steel, [x, .22, .082]));
      return v });
      const m = mouth(el, root);
      v.scale.setScalar(1.4); v.position.set(m.x - MS * .2, m.y - .4, m.z + .32);
      orient(v, V3(-MS * .55, .8, .25), V3(0, .2, 1));
      onSpine(el, root, v, st); pop(st, v, 0);
      const bow = reuse("bow", () => { const bow = new THREE.Group();     // frog at her hand, along +y
      bow.add(mesh(taper(.012, .007, 1.55), gloss("#5A3218", { roughness: .3 })));
      bow.add(mesh(new THREE.BoxGeometry(.006, 1.42, .022), std("#FFF7E6", { roughness: .8 }), [.032, .78, 0]));
      bow.add(mesh(new THREE.BoxGeometry(.035, .1, .04), ebony, [.018, .06, 0]));
      bow.add(mesh(new THREE.CylinderGeometry(.014, .014, .02, 10), metal("#D9DEE6"), [0, .12, 0]));
      bow.add(mesh(new THREE.BoxGeometry(.03, .05, .025), std("#F3EBDD"), [.018, 1.53, 0]));
      return bow }); root.add(bow);
      return { v, bow, bridge: V3(0, -.06, .1), fx: notes(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, beat = .7;
      const s = Math.sin(t * Math.PI / (2 * beat)), stroke = Math.sign(s) * Math.pow(Math.abs(s), .55);        // long strokes, quick turnarounds
      const ph = frac(t / (8 * beat)), flo = ph > .72 ? Math.sin((ph - .72) / .28 * Math.PI) : 0;                 // a flourish at the end of each phrase
      arm(el, st, "off", 1.25 + .015 * Math.sin(t * 36), .95);                                                   // holds the neck, vibrato
      arm(el, st, "main", 1.42 - .12 * flo, .36 + .3 * stroke + .25 * flo);                                       // bows
      bend(el, "spine", .1 - .2 * flo, MS * .1 * stroke, MS * (.07 + .04 * stroke), w);
      bend(el, "head", .05 - .22 * flo, MS * .1, MS * .3, w);                                                    // cheek on the violin
      feet(el, t, beat, .28, w, false); wag(el, t, .22, 2.8, w);
      el._wrap.position.y += .025 * pulse(t, beat, 5) * w; el.eyes = "";
      const h = tip(el, "main", root, .55), b = toRoot(root, st.v, st.bridge);
      point(st.bow, h, b.add(V3(0, 0, .06)));
      st.fx.every(t, beat, toRoot(root, st.v, V3(0, .5, .1)), V3(-MS * .3, .7, .05), (Math.random() - .5) * 2); st.fx.step(t);
    },
  },

  /* ---------- restaurant: a little table, a plate of spaghetti, a napkin bib; twirl, slurp, chew happily ---------- */
  spaghetti: {
    build(root, el, st) {
      const T = reuse("table", () => { const T = new THREE.Group();
      const ging = canvasTex("gingham", 128, 128, (g, w, h) => { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(220,40,50,.55)"; for (let i = 0; i < 8; i++) { g.fillRect(i * 16, 0, 8, h); g.fillRect(0, i * 16, w, 8) } });
      ging.wrapS = ging.wrapT = THREE.RepeatWrapping; ging.repeat.set(3, 3);
      const cloth = std("#ffffff", { map: ging, roughness: .85 });
      T.add(mesh(new THREE.CylinderGeometry(.66, .66, .04, 40), cloth, [0, 1.0, 0]));
      T.add(mesh(new THREE.CylinderGeometry(.665, .74, .24, 40, 1, true), std("#ffffff", { map: ging, roughness: .85, side: THREE.DoubleSide }), [0, .87, 0]));
      T.add(mesh(new THREE.CylinderGeometry(.045, .06, .78, 12), wood("#5B3A22", "#2E1C10"), [0, .38, 0]));
      T.add(mesh(new THREE.CylinderGeometry(.22, .26, .04, 24), wood("#5B3A22", "#2E1C10"), [0, .02, 0]));
      const plate = new THREE.LatheGeometry([[0, 0], [.33, 0], [.37, .015], [.45, .055], [.48, .065], [.485, .06]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
      T.add(mesh(plate, gloss("#FFFFFF", { roughness: .25, side: THREE.DoubleSide }), [0, 1.025, 0]));
      T.add(mesh(new THREE.TorusGeometry(.455, .006, 6, 48), std("#2F6FD6"), [0, 1.083, 0], [Math.PI / 2, 0, 0]));
      const pasta = gloss("#F6C75A", { roughness: .35, clearcoat: .4 });
      T.add(mesh(new THREE.SphereGeometry(.26, 24, 14), pasta, [0, 1.07, 0], [0, 0, 0], [1, .32, 1]));
      for (let n = 0; n < 22; n++) {                                         // a nest of noodles
        const pts = [], a0 = n * 2.4, turns = 1.2 + (n % 4) * .3;
        for (let i = 0; i <= 10; i++) { const k = i / 10, a = a0 + k * turns * TAU, r = .25 * (1 - k * .75) + .02 * Math.sin(n + i);
          pts.push(V3(Math.cos(a) * r, 1.1 + .07 * Math.sin(k * Math.PI) + .015 * (n % 3), Math.sin(a) * r)) }
        T.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .013, 5), pasta));
      }
      T.add(mesh(lumpy(new THREE.SphereGeometry(.13, 28, 18), .08, 2), gloss("#D2321F", { roughness: .2 }), [0, 1.19, 0], [0, 0, 0], [1.1, .42, 1]));
      for (const [x, z, s] of [[.07, .05, 1], [-.06, -.04, .9], [.01, -.08, .8]]) T.add(mesh(lumpy(new THREE.SphereGeometry(.055 * s, 16, 12), .12, x * 50), std("#6E3417", { roughness: .85 }), [x, 1.235, z]));
      const leaf = new THREE.Shape(); leaf.moveTo(0, 0); leaf.quadraticCurveTo(.035, .03, 0, .08); leaf.quadraticCurveTo(-.035, .03, 0, 0);
      for (const [x, z, r] of [[.02, .02, .4], [-.04, .03, -1.1]]) T.add(mesh(extrude(leaf, .004, .002, 1), std("#3E9B3A", { roughness: .5 }), [x, 1.27, z], [-1.2, 0, r]));
      for (let i = 0; i < 16; i++) T.add(mesh(new THREE.BoxGeometry(.012, .006, .012), std("#FFF6DC"), [.12 * Math.sin(i * 2.3), 1.24 + .01 * (i % 2), .1 * Math.cos(i * 1.7)], [i, i * .5, 0]));
      return T }); T.position.set(0, -.27, 1.15); root.add(T); pop(st, T, 0);
      const ging = TEX.gingham, pasta = gloss("#F6C75A", { roughness: .35, clearcoat: .4 });
      const bib = new THREE.Shape(); bib.moveTo(-.28, 0); bib.lineTo(.28, 0); bib.quadraticCurveTo(.05, -.32, 0, -.4); bib.quadraticCurveTo(-.05, -.32, -.28, 0);
      const m = mouth(el, root), nap = mesh(GEO.bib ??= extrude(bib, .012, .008, 2), std("#ffffff", { map: ging, roughness: .9 }), [m.x, m.y + .01, .9], [-.12, 0, 0]);
      onSpine(el, root, nap, st); pop(st, nap, .15);
      const fork = reuse("fork2", () => { const silver = metal("#EEF1F6", .14), fork = new THREE.Group();
      fork.add(mesh(new THREE.BoxGeometry(.06, .5, .022), silver, [0, .25, 0])); fork.add(mesh(new THREE.BoxGeometry(.09, .08, .02), silver, [0, .54, 0]));
      for (const x of [-.033, -.011, .011, .033]) fork.add(mesh(new THREE.BoxGeometry(.013, .15, .013), silver, [x, .65, 0]));
      return fork });
      const ball = mesh(GEO.ball ??= new THREE.TorusGeometry(.06, .04, 10, 20), pasta, [0, .66, 0], [Math.PI / 2, 0, 0]); fork.add(ball);
      root.add(fork);
      const strands = [];                                                    // noodles hanging from the forkful down to the plate
      for (let j = 0; j < 3; j++) { const g = new THREE.Group(); for (let i = 0; i < 7; i++) g.add(mesh(GEO.strand ??= new THREE.CylinderGeometry(.024, .024, 1, 6).translate(0, .5, 0), pasta)); root.add(g); g.visible = false; strands.push(g) }
      return { fork, ball, strands, plateTop: V3(0, .97, 1.15) };
    },
    step(el, st, t, root) {
      // twirl in the plate, lift the forkful to her mouth with noodles hanging down, slurp them up, chew happily
      const MS = MSign(el), w = st.w, c = t % 3.4, P = st.plateTop, m = mouth(el, root).add(V3(0, -.02, .16));
      const twirlAt = a => V3(P.x + .035 * Math.cos(a), P.y + .02, P.z - .05 + .035 * Math.sin(a));
      let lean = .1, fwd = 1.15, out = -.25, tipAt, spin = 0, hang = 0, slurp = 0;
      el.eyes = "round";
      if (c < 1.2) {                                                        // twirl, eyes on the plate
        const a = c / 1.2 * TAU * 2.5; spin = a; tipAt = twirlAt(a); fwd = 1.15 + .04 * Math.sin(a);
        st.ball.scale.setScalar(.3 + .7 * smooth(c / 1.2)); bend(el, "head", .2, 0, 0, w);
      } else if (c < 1.75) {                                                // lift it up, noodles trailing to the plate
        const u = smooth((c - 1.2) / .55); tipAt = twirlAt(TAU * 2.5).lerp(m, u); hang = 1;
        fwd = 1.15 + .5 * u; out = -.25 - .25 * u; lean = .1 - .06 * u; st.ball.scale.setScalar(1); bend(el, "head", .2 - .26 * u, 0, 0, w);
      } else if (c < 2.25) {                                                // slurp!
        const u = (c - 1.75) / .5; tipAt = m.clone(); hang = 1; slurp = easeIn(u); fwd = 1.65; out = -.5; lean = .04; el.eyes = "";
        st.ball.scale.setScalar(Math.max(.01, 1 - u)); bend(el, "head", -.06, 0, 0, w); el.blush = Math.max(el.blush || 0, 1.3);
        el._wrap.scale.y *= 1 + .03 * Math.sin(u * Math.PI);
      } else {                                                              // chew, happy feet; the fork goes back down
        const u = (c - 2.25) / 1.15; el.eyes = ""; tipAt = m.clone().lerp(twirlAt(0), smooth(Math.min(1, u * 1.6)));
        fwd = 1.65 - .5 * smooth(Math.min(1, u * 1.6)); out = -.5 + .25 * smooth(Math.min(1, u * 1.6)); lean = .05; st.ball.scale.setScalar(.01);
        bend(el, "head", .1 * pulse(u * 3, 1, 4), MS * .08 * Math.sin(u * TAU * 1.5), 0, w);
        bend(el, "spine", 0, 0, .06 * Math.sin(u * TAU * 2), w); feet(el, u * 3, 1, .3, w);
        el._wrap.scale.y *= 1 - .03 * Math.abs(Math.sin(u * TAU * 1.5));
      }
      bend(el, "spine", lean, 0, 0, w); wag(el, t, .3, 1.6, w);
      arm(el, st, "main", fwd, out); arm(el, st, "off", .55, .18);
      const h = tip(el, "main", root, .55); hold(st.fork, h, tipAt, .74); st.fork.rotateY(spin);
      st.strands.forEach((g, j) => {                                       // each noodle: from the forkful down to the plate, swaying; slurped up from the bottom
        g.visible = hang > 0 && slurp < .97; if (!g.visible) return;
        const top = tipAt.clone().add(V3((j - 1) * .03, -.03, 0)), bot = V3(P.x + (j - 1) * .07, P.y + .03, P.z - .02).lerp(top, slurp), pts = [];
        for (let i = 0; i <= 7; i++) { const k = i / 7, p = top.clone().lerp(bot, k);
          p.x += .05 * Math.sin(k * Math.PI) * Math.sin(t * 7 + j * 2) * (1 - slurp); p.z += .07 * Math.sin(k * Math.PI) * (1 - slurp); pts.push(p) }
        g.children.forEach((s, i) => stretch(s, pts[i], pts[i + 1]));
      });
      say(el, 6.8, ["Mmm! 🍝", "Nom nom nom", "Bellissimo!"], t, st, 2.6);
    },
  },

  /* ---------- art / workshops: an easel, palette in hand; dab, sweep, step back and look; the picture appears ---------- */
  paint: {
    build(root, el, st) {
      const MS = MSign(el), wd = wood("#C8955A", "#7A4E22"), inner = !!el.actInner;
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 304;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const side = std("#EFE6D6", { roughness: .9 }), face = std("#ffffff", { map: tex, roughness: .9, own: true });
      let e = null, board = null, P = null;
      if (!inner) {                                                         // an easel beside her, the palette in her other hand
        e = reuse("easel", () => { const e = new THREE.Group();
          for (const [x, z] of [[-.33, .14], [.33, .14], [0, -.38]]) { const r = mesh(new THREE.BoxGeometry(.045, 1, .045).translate(0, .5, 0), wd); stretch(r, V3(x, 0, z), V3(x * .25, 2.12, 0)); e.add(r) }
          e.add(mesh(new THREE.BoxGeometry(.86, .045, .13), wd, [0, 1.06, .1]));
          e.add(mesh(new THREE.BoxGeometry(.12, .07, .06), wd, [0, 2.06, .1])); return e });
        e.position.set(MS * 1.85, 0, .15); e.rotation.y = -MS * .785; root.add(e); pop(st, e, 0);
        e.add(mesh(GEO.canvas ??= new THREE.BoxGeometry(.8, .95, .045), [side, side, side, side, face, side], [0, 1.6, .13]));
        P = reuse("palette", () => { const pal = new THREE.Shape(); pal.absellipse(0, 0, .26, .19, 0, TAU, false, 0);
          const hole = new THREE.Path(); hole.absellipse(-.15, -.06, .04, .035, 0, TAU, false, 0); pal.holes.push(hole);
          const P = new THREE.Group(); P.add(mesh(extrude(pal, .018, .01, 2), wood("#D9B07A", "#9C6E3C")));
          [["#FF5D8F", .08, .08], ["#FFD23F", .16, -.02], ["#4CB8FF", .05, -.1], ["#7BD389", -.04, .1], ["#FFFFFF", -.07, -.02]].forEach(([c, x, y]) =>
            P.add(mesh(lumpy(new THREE.SphereGeometry(.035, 14, 10), .15, x * 40), gloss(c, { roughness: .2 }), [x, y, .02], [0, 0, 0], [1, 1, .5])));
          return P }); root.add(P);
      } else {                                                              // a small board held up in her other hand
        board = new THREE.Group(); board.add(mesh(GEO.board ??= new THREE.BoxGeometry(.52, .64, .035), [side, side, side, side, face, side])); root.add(board); pop(st, board, 0);
      }
      const B = reuse("brush", () => { const B = new THREE.Group(); B.add(mesh(taper(.016, .011, .5), gloss("#C0392B", { roughness: .3 })));
        B.add(mesh(new THREE.CylinderGeometry(.017, .017, .07, 12).translate(0, .535, 0), metal("#D8DCE3"))); return B });
      const bt = mesh(GEO.bristle ??= new THREE.ConeGeometry(.024, .1, 12).rotateX(Math.PI).translate(0, .62, 0), std("#FF5D8F", { roughness: .7, own: true })); B.add(bt); root.add(B);
      return { e, board, P, surf: inner ? { o: board, w: .52, h: .64, y: 0, z: .025 } : { o: e, w: .8, h: .95, y: 1.6, z: .17 }, cv, g: cv.getContext("2d"), tex, B, bt, fx: sparkles(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, done = t > PAINT_T + .2, c = t % 3.3, look = !done && c > 2.35, S = st.surf;
      if (st.e) el._wrap.rotation.y += MS * .35 * w;                        // turned a little to her easel
      const prog = Math.min(1, t / PAINT_T), q = Math.round(prog * 120);
      if (q !== st.q) { st.q = q; st.cur = paintTo(st.g, st.cv.width, st.cv.height, prog); st.tex.needsUpdate = true }
      const P = st.cur, dab = Math.pow(pulse(t, .36, 6), .6), sweep = Math.sin(t * TAU / 1.1);
      if (look) {                                                           // step back, tilt the head, consider it
        const u = (c - 2.35) / .95;
        arm(el, st, "main", .55, .55); bend(el, "spine", -.12 * Math.sin(u * Math.PI), 0, 0, w); bend(el, "head", -.05, 0, -MS * .28 * Math.sin(u * Math.PI), w); el.eyes = "round";
      } else if (done) {                                                    // ta-da: presents it
        arm(el, st, "main", .4, 1.6 + .15 * Math.sin(t * 6)); bend(el, "spine", -.06, 0, 0, w); el.eyes = "";
        el._wrap.position.y += .08 * Math.abs(Math.sin(t * 5)) * w;
      } else if (st.e) {
        arm(el, st, "main", 1.2 + .08 * dab, .6 + .1 * sweep); bend(el, "spine", .06, 0, -MS * .08, w); bend(el, "head", .06, MS * .25, 0, w); el.eyes = "round";
      } else {
        arm(el, st, "main", 1.35 + .06 * dab, -.15 + .08 * sweep); bend(el, "spine", .05, 0, 0, w); bend(el, "head", .12, 0, 0, w); el.eyes = "round";
      }
      if (st.board) { arm(el, st, "off", 1.25, .1); st.board.position.copy(tip(el, "off", root, .55)).add(V3(-MS * .55, .38, .32)); st.board.rotation.set(-.18, MS * .28, 0) }
      else arm(el, st, "off", .95, .55);
      feet(el, t, .72, .18, w, false); wag(el, t, .25, 2, w);
      const h = tip(el, "main", root, .55), target = toRoot(root, S.o, V3((P.u - .5) * S.w, S.y + (.5 - P.v) * S.h, S.z));
      if (look || done) { point(st.B, h, h.clone().add(V3(0, 1, .2))); st.B.scale.set(1, 1, 1) }
      else { const L = Math.max(.66, Math.min(1.05, h.distanceTo(target))); hold(st.B, h, target.add(V3(-MS * .02, 0, .02)), L); st.B.scale.set(1, L / .66, 1) }
      st.bt.material.color.set(P.color);
      if (st.P) { st.P.position.copy(tip(el, "off", root, .5)); st.P.rotation.set(-.9, 0, -MS * .3) }
      if (done && !st.done) { st.done = true; if (!el.actIndex) el._say?.("Ta-da! 🎨", ""); for (let i = 0; i < 6; i++) st.fx.emit(t, toRoot(root, S.o, V3((i - 2.5) * S.w / 6, S.y + S.h * .55, .2)), V3((i - 2.5) * .15, .5, .1), i - 2.5) }
      st.fx.step(t);
    },
  },

  /* ---------- jazz: saxophone, swinging, leaning back on the long notes ---------- */
  sax: {
    build(root, el, st) {
      const MS = MSign(el), s = reuse("sax", () => { const brass = metal("#DFA841", .2), s = new THREE.Group();
      const path = [V3(0, .72, .03), V3(0, .6, .02), V3(0, .3, 0), V3(0, -.05, 0), V3(.02, -.3, 0), V3(.1, -.42, 0), V3(.2, -.36, 0), V3(.24, -.16, 0)];
      const curve = new THREE.CatmullRomCurve3(path), N = 60, geo = new THREE.TubeGeometry(curve, N, 1, 14), pos = geo.attributes.position;
      for (let i = 0; i <= N; i++) { const k = i / N, r = .018 + .045 * Math.pow(k, 1.4), c = curve.getPointAt(k);   // the bore widens towards the bell
        for (let j = 0; j <= 14; j++) { const idx = i * 15 + j, v = V3().fromBufferAttribute(pos, idx).sub(c).normalize().multiplyScalar(r).add(c); pos.setXYZ(idx, v.x, v.y, v.z) } }
      geo.computeVertexNormals(); s.add(new THREE.Mesh(geo, brass));
      s.add(mesh(new THREE.LatheGeometry([[.06, 0], [.075, .05], [.11, .1], [.16, .13], [.17, .135]].map(([x, y]) => new THREE.Vector2(x, y)), 28), metal("#DFA841", .2, { side: THREE.DoubleSide }), [.245, -.17, 0]));
      s.add(mesh(new THREE.CylinderGeometry(.012, .02, .1, 10), gloss("#111111"), [0, .77, .03]));
      for (let i = 0; i < 6; i++) s.add(mesh(new THREE.CylinderGeometry(.022, .022, .012, 14), gloss("#F6EEDC", { roughness: .15 }), [0, .45 - i * .1, .045], [Math.PI / 2, 0, 0]));
      return s });
      const m = mouth(el, root); s.scale.setScalar(1.7); s.position.set(m.x - MS * .02, m.y - .95, m.z + .5); s.rotation.set(-.45, 0, MS * .3);
      onSpine(el, root, s, st); pop(st, s, 0);
      return { s, fx: notes(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, beat = .58, swing = (t % (2 * beat)) < 1.33 * beat ? 1 : 0;
      const phrase = frac(t / (4 * beat)), held = Math.sin(phrase * Math.PI);                 // lean back into the long note, forward to breathe
      arm(el, st, "main", 1.2 + .03 * Math.sin(t * 13), -.05); arm(el, st, "off", 1.5 + .03 * Math.sin(t * 11 + 1), -.1);
      bend(el, "spine", .08 - .22 * held, MS * .06 * Math.sin(t * TAU / (4 * beat)), MS * .05 * Math.sin(t * TAU / (2 * beat)), w);
      bend(el, "head", -.1 * held, 0, MS * .1, w);
      feet(el, t, beat, .25 * swing + .1, w); wag(el, t, .3, 2 * beat, w);
      el._wrap.position.y += .03 * pulse(t, beat, 6) * w; el.eyes = "";
      st.fx.every(t, beat * .9, toRoot(root, st.s, V3(.28, -.02, 0)), V3(-MS * .35, .65, .05), (Math.random() - .5) * 2); st.fx.step(t);
    },
  },

  /* ---------- concerts: electric guitar; strum on the beat, headbang, jump every bar ---------- */
  guitar: {
    build(root, el, st) {
      const MS = MSign(el), g = reuse("guitar", () => { const g = new THREE.Group(), red = gloss("#E23B3B", { roughness: .22 }), black = gloss("#16131A", { roughness: .3 });
      const b = new THREE.Shape();
      b.moveTo(0, -.36); b.bezierCurveTo(.26, -.36, .33, -.18, .27, -.04); b.bezierCurveTo(.22, .05, .26, .12, .3, .24); b.bezierCurveTo(.26, .3, .19, .22, .13, .17);
      b.bezierCurveTo(.06, .2, -.06, .2, -.11, .15); b.bezierCurveTo(-.17, .26, -.27, .3, -.26, .2); b.bezierCurveTo(-.22, .1, -.22, .04, -.27, -.04); b.bezierCurveTo(-.33, -.18, -.26, -.36, 0, -.36);
      g.add(mesh(extrude(b, .07, .02, 4, 32), red));
      const guard = new THREE.Shape(); guard.moveTo(-.05, -.26); guard.bezierCurveTo(.14, -.3, .2, -.15, .12, -.04); guard.bezierCurveTo(.08, .06, .02, .14, -.06, .12); guard.bezierCurveTo(-.14, .1, -.16, -.2, -.05, -.26);
      g.add(mesh(extrude(guard, .006, .003, 1), gloss("#FAF7F2", { roughness: .2 }), [0, 0, .06]));
      for (const y of [-.14, -.04, .06]) g.add(mesh(new THREE.BoxGeometry(.1, .025, .012), black, [0, y, .066]));
      for (const [x, y] of [[.13, -.2], [.16, -.12]]) g.add(mesh(new THREE.CylinderGeometry(.018, .02, .02, 14), metal("#DADDE3"), [x, y, .07], [Math.PI / 2, 0, 0]));
      g.add(mesh(new THREE.BoxGeometry(.065, .78, .035), wood("#D9A86C", "#8A5A2B"), [0, .55, .02]));
      for (let i = 0; i < 12; i++) g.add(mesh(new THREE.BoxGeometry(.066, .004, .006), metal("#E8EAEE"), [0, .23 + i * .055, .04]));
      g.add(mesh(new THREE.BoxGeometry(.11, .2, .03), black, [.015, 1.03, .02], [0, 0, -.1]));
      for (let i = 0; i < 6; i++) g.add(mesh(new THREE.CylinderGeometry(.0022, .0022, 1.2, 4), metal("#F1F3F6", .15), [-.022 + i * .009, .38, .045]));
      return g });
      g.scale.setScalar(1.35); g.position.set(MS * .12, 1.12, 1.08); orient(g, V3(-MS * .62, .78, .12), V3(0, 0, 1));
      onSpine(el, root, g, st); pop(st, g, 0);
      return { g, fx: notes(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, beat = .47, strum = 1 - easeOut(frac(t / (beat / 2))), bar = frac(t / (4 * beat));
      const jump = bar < .22 ? Math.sin(bar / .22 * Math.PI) : 0, squash = bar > .22 && bar < .32 ? Math.sin((bar - .22) / .1 * Math.PI) : 0;
      arm(el, st, "main", .72, .12 + .34 * strum); arm(el, st, "off", 1.02, .95 + .04 * Math.sin(t * 9));
      bend(el, "head", .28 * pulse(t, beat, 8) - .05, 0, MS * .08, w); bend(el, "spine", .1 * pulse(t, beat, 6) - .1 * jump, 0, MS * .06, w);
      feet(el, t, beat, .3, w, false); wag(el, t, .4, beat * 2, w);
      el._wrap.position.y += .28 * jump * w; el._wrap.scale.y *= 1 - .08 * squash * w; el.eyes = "";
      st.fx.every(t, beat * 1.2, V3(-MS * .1, 2.2, .9), V3(-MS * .4, .7, .05), (Math.random() - .5) * 2); st.fx.step(t);
    },
  },

  /* ---------- comedy: belly laughs in bursts, slapping her knee, falling back; comic "HA!"s ---------- */
  laugh: {
    clip: ["cheer", 1, true],
    build(root) { return { ha: comic(root, "HA!"), ha2: comic(root, "HA HA", "#FF8AC4") } },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, c = (t + (el.actIndex || 0) * .6) % 2.4, on = c < 1.4, k = on ? Math.sin(c / 1.4 * Math.PI) : 0;
      const shake = on ? Math.sin(c * 30) * .5 + .5 : 0;
      bend(el, "spine", -.18 * k + .08 * shake * k, 0, MS * .08 * Math.sin(t * 7), w);
      bend(el, "head", -.2 * k, 0, MS * .12 * k, w);
      arm(el, st, "main", .35 + .25 * pulse(c, .35, 6), .25); arm(el, st, "off", .5, -.25);    // knee slaps
      feet(el, c, .35, on ? .4 : .05, w);
      el._wrap.position.y += .08 * shake * k * w; el.eyes = ""; el.blush = Math.max(el.blush || 0, 1.1 + .4 * k);
      if (on) (Math.floor(c / .45) % 2 ? st.ha2 : st.ha).every(t, .45, V3(-MS * .55 + .2 * Math.sin(t * 3), 2.75, .7), V3(-MS * .35, .5, 0), (Math.random() - .5) * .8);
      st.ha.step(t); st.ha2.step(t);
    },
  },

  /* ---------- theatre: comedy and tragedy masks on sticks; dip, then a big reveal in front of the face ---------- */
  clap: {
    build(root, el, st) {
      const happy = !((el.actIndex || 0) % 2), mk = reuse("mask" + happy, () => { const M = new THREE.Shape();
      M.moveTo(0, .34); M.bezierCurveTo(.2, .34, .27, .2, .26, .04); M.bezierCurveTo(.25, -.16, .14, -.3, 0, -.32); M.bezierCurveTo(-.14, -.3, -.25, -.16, -.26, .04); M.bezierCurveTo(-.27, .2, -.2, .34, 0, .34);
      for (const x of [-.1, .1]) { const e = new THREE.Path(); if (happy) { e.moveTo(x - .06, .07); e.quadraticCurveTo(x, .15, x + .06, .07); e.quadraticCurveTo(x, .1, x - .06, .07) }
        else { e.moveTo(x - .06, .1); e.quadraticCurveTo(x, .02, x + .06, .1); e.quadraticCurveTo(x, .06, x - .06, .1) } M.holes.push(e) }
      const mo = new THREE.Path(); if (happy) { mo.moveTo(-.12, -.1); mo.quadraticCurveTo(0, -.26, .12, -.1); mo.quadraticCurveTo(0, -.16, -.12, -.1) } else { mo.moveTo(-.11, -.2); mo.quadraticCurveTo(0, -.06, .11, -.2); mo.quadraticCurveTo(0, -.14, -.11, -.2) } M.holes.push(mo);
      const geo = extrude(M, .05, .02, 3, 32), p = geo.attributes.position, v = V3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); p.setZ(i, v.z + .12 * (1 - (v.x * v.x) / .07)) } geo.computeVertexNormals();   // curved like a face
      const mk = new THREE.Group(); mk.add(mesh(geo, metal(happy ? "#E8B53A" : "#C9D2E6", .28)));
      const lining = new THREE.Shape(); lining.moveTo(0, .3); lining.bezierCurveTo(.18, .3, .24, .18, .23, .04); lining.bezierCurveTo(.22, -.14, .12, -.27, 0, -.29); lining.bezierCurveTo(-.12, -.27, -.22, -.14, -.23, .04); lining.bezierCurveTo(-.24, .18, -.18, .3, 0, .3);
      mk.add(mesh(new THREE.ShapeGeometry(lining, 24), std("#1C1228", { roughness: .9 }), [0, 0, -.01]));
      mk.scale.setScalar(1.25);
      mk.add(mesh(new THREE.TorusGeometry(.04, .012, 8, 18), gloss(happy ? "#E8434A" : "#5B6BFF"), [.24, .2, .05], [0, 0, .5]));
      return mk });
      root.add(mk); pop(st, mk, .1);
      const stick = mesh(taper(.015, .012, 1), gloss("#3A2617", { roughness: .3 })); root.add(stick);
      return { mk, stick, fx: sparkles(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, c = (t + (el.actIndex || 0) * 1.3) % 2.6, shown = c > .6 && c < 1.6 ? 1 : 0;
      const up = c < .15 ? -.15 * Math.sin(c / .15 * Math.PI) : c < .6 ? backOut((c - .15) / .45) : c < 1.6 ? 1 : c < 2 ? 1 - smooth((c - 1.6) / .4) : 0;
      const u = clamp(up, 0, 1.2);
      arm(el, st, "main", .8 + .6 * u, .55 - .15 * u); arm(el, st, "off", .25 + .2 * shown, .5 + .9 * shown);   // other arm flung out on the reveal
      bend(el, "spine", -.08 * shown, 0, MS * .1 * Math.sin(t * 6) * shown, w);
      bend(el, "head", 0, 0, MS * .15 * u, w); wag(el, t, .25, 1.4, w);
      const h = tip(el, "main", root, .55), face = mouth(el, root).add(V3(0, .3, .38)), side = V3(MS * (el.actInner ? .78 : 1.05), 2.0, .95);
      st.mk.position.copy(side).lerp(face, clamp(up, -.2, 1.1)); st.mk.rotation.set(0, (1 - u) * MS * .55, (1 - u) * -MS * .25);
      stretch(st.stick, h, st.mk.position.clone().add(V3(0, -.3, 0)));
      if (c > .58 && c < .64 && st.rev !== Math.floor((t + (el.actIndex || 0) * 1.3) / 2.6)) { st.rev = Math.floor((t + (el.actIndex || 0) * 1.3) / 2.6); for (let i = 0; i < 4; i++) st.fx.emit(t, st.mk.position.clone().add(V3(0, .1, .1)), V3((i - 1.5) * .4, .4 + .1 * i, .2), i - 1.5) }
      st.fx.step(t); el.eyes = u > .5 ? "" : "round";
      say(el, 5.2, ["Bravo! 👏", "Encore!", "🎭"], t, st, 1);
    },
  },

  /* ---------- museum: a gilded frame; lean in, step back, tilt the head, nod ---------- */
  museum: {
    build(root, el, st) {
      if (el.actInner) return {};
      const MS = MSign(el), f = reuse("frame", () => { const f = new THREE.Group();
      const wd = wood("#6B4A2E", "#3B2817");
      for (const x of [-.26, .26]) { const r = mesh(new THREE.BoxGeometry(.04, 1, .04).translate(0, .5, 0), wd); stretch(r, V3(x, 0, .12), V3(x * .55, 1.35, 0)); f.add(r) }
      const art = canvasTex("museumArt", 200, 240, (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h * .6); sky.addColorStop(0, "#1B2C63"); sky.addColorStop(1, "#5A7BD8"); g.fillStyle = sky; g.fillRect(0, 0, w, h);
        g.lineCap = "round"; for (let i = 0; i < 9; i++) { g.strokeStyle = ["#9EC5FF", "#DCE9FF", "#7FA6F2"][i % 3]; g.globalAlpha = .7; g.lineWidth = 6; g.beginPath(); g.arc(40 + i * 18, 60 + (i % 3) * 14, 16 + (i % 4) * 6, .3, 4.2); g.stroke() }
        g.globalAlpha = 1; const sun = g.createRadialGradient(152, 46, 2, 152, 46, 30); sun.addColorStop(0, "#FFF3B0"); sun.addColorStop(1, "rgba(255,210,80,0)"); g.fillStyle = sun; g.fillRect(100, 0, 100, 100);
        g.fillStyle = "#FFE27A"; g.beginPath(); g.arc(152, 46, 13, 0, TAU); g.fill();
        g.fillStyle = "#1F4D36"; g.beginPath(); g.moveTo(0, h); g.quadraticCurveTo(60, 150, 110, 178); g.quadraticCurveTo(160, 150, w, 168); g.lineTo(w, h); g.fill();
        g.fillStyle = "#0E2419"; g.beginPath(); g.moveTo(38, h); g.quadraticCurveTo(26, 120, 50, 70); g.quadraticCurveTo(64, 140, 58, h); g.fill();
      });
      f.add(mesh(new THREE.PlaneGeometry(.6, .72), std("#ffffff", { map: art, roughness: .85 }), [0, 1.66, .035]));
      const fr = new THREE.Shape(); fr.moveTo(-.4, -.46); fr.lineTo(.4, -.46); fr.lineTo(.4, .46); fr.lineTo(-.4, .46); fr.closePath();
      const hl = new THREE.Path(); hl.moveTo(-.3, -.36); hl.lineTo(-.3, .36); hl.lineTo(.3, .36); hl.lineTo(.3, -.36); hl.closePath(); fr.holes.push(hl);
      f.add(mesh(extrude(fr, .05, .025, 3, 4), metal("#D6A33A", .3), [0, 1.66, .03]));
      for (const [x, y] of [[-.38, -.44], [.38, -.44], [-.38, .44], [.38, .44]]) f.add(mesh(new THREE.SphereGeometry(.045, 12, 10), metal("#E2B24A", .25), [x, 1.66 + y, .07]));
      return f }); f.position.set(MS * 1.22, 0, .88); f.rotation.y = -MS * .55; root.add(f); pop(st, f, 0);
      return { f };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, c = t % 4.4;
      el._wrap.rotation.y += MS * .55 * w;
      if (c < 1.6) { const u = smooth(c / .8) - smooth((c - 1.2) / .4); bend(el, "spine", .18 * u, 0, -MS * .06 * u, w); bend(el, "head", .12 * u, 0, 0, w); el.eyes = "round"; arm(el, st, "off", 1.45, -.45) }   // leans in
      else if (c < 3.2) { const u = Math.sin((c - 1.6) / 1.6 * Math.PI); bend(el, "spine", -.08 * u, 0, 0, w); bend(el, "head", -.05, 0, -MS * .3 * u, w); el.eyes = "round"; arm(el, st, "off", 1.45, -.45) }   // steps back, tilts
      else { const u = (c - 3.2) / 1.2; bend(el, "head", .18 * pulse(u * 2, 1, 5), 0, 0, w); el.eyes = ""; arm(el, st, "off", .5, .3) }   // nods
      arm(el, st, "main", .25, .2); wag(el, t, .18, 3, w);
      say(el, 6, ["Ooh… 🧐", "Fascinating.", "The brushwork!"], t, st, 3.3);
    },
  },

  /* ---------- sports: foam finger; "let's go!" chant, jump on the one ---------- */
  foam: {
    clip: ["cheer", 1, true],
    build(root, el, st) {
      const f = reuse("foam", () => { const c = gloss("#2F6BFF", { roughness: .55, clearcoat: .3 }), f = new THREE.Group(), h = new THREE.Shape();
      h.moveTo(-.16, -.2); h.lineTo(.16, -.2); h.bezierCurveTo(.2, -.05, .2, .08, .14, .14); h.lineTo(.09, .16); h.lineTo(.09, .5); h.bezierCurveTo(.09, .57, -.02, .57, -.02, .5); h.lineTo(-.02, .16); h.bezierCurveTo(-.12, .16, -.2, .08, -.18, -.05); h.closePath();
      f.add(mesh(extrude(h, .1, .035, 3, 20), c));
      f.add(mesh(new THREE.PlaneGeometry(.22, .14), std("#ffffff", { map: canvasTex("no1", 128, 80, (g, w, hh) => { g.fillStyle = "#fff"; g.font = "900 64px 'Bricolage Grotesque', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("#1", w / 2, hh / 2) }), transparent: true }), [0, -.06, .09]));
      return f }); root.add(f); return { f, fx: sparkles(root, "#9FC0FF") };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, beat = .42, bar = frac(t / (4 * beat)), b = Math.floor(bar * 4);
      const pump = b < 2 ? easeOut(frac(t / beat) * 3) * (1 - smooth(frac(t / beat))) : .3 * pulse(t, beat / 2, 10);
      const jump = bar < .2 ? Math.sin(bar / .2 * Math.PI) : 0, crouch = bar > .9 ? Math.sin((bar - .9) / .1 * Math.PI) : 0;
      arm(el, st, "main", .3, 2.1 + .55 * pump); arm(el, st, "off", .3, .6 + .8 * pump);
      bend(el, "spine", -.08 * pump + .12 * crouch, 0, -MS * .08 * pump, w); bend(el, "head", -.1 * pump, 0, 0, w);
      feet(el, t, beat, .3, w); wag(el, t, .5, beat, w);
      el._wrap.position.y += .3 * jump * w; el._wrap.scale.y *= 1 - .1 * crouch * w; el.eyes = "";
      const h = tip(el, "main", root, .5); st.f.position.copy(h); st.f.rotation.set(0, -MS * .3, MS * .2 * (pump - .5));
      if (jump > .95 && st.j !== Math.floor(t / (4 * beat))) { st.j = Math.floor(t / (4 * beat)); for (let i = 0; i < 3; i++) st.fx.emit(t, h.clone().add(V3(0, .5, 0)), V3((i - 1) * .4, .6, .1), i - 1) }
      st.fx.step(t);
      say(el, 4.2, ["Let's gooo! 🏆", "DEFENSE!", "WOOO!"], t, st, 1);
    },
  },

  /* ---------- fitness: hex dumbbells, alternating presses with effort ---------- */
  lift: {
    build(root, el, st) {
      const mk = () => { const d = reuse("dumbbell", () => { const d = new THREE.Group(), plate = gloss("#2B2B33", { roughness: .4 }), chrome = metal("#E1E5EC", .15);
        d.add(mesh(new THREE.CylinderGeometry(.03, .03, .62, 12), chrome, [0, 0, 0], [0, 0, Math.PI / 2]));
        for (const x of [-.25, .25]) { d.add(mesh(new THREE.CylinderGeometry(.19, .19, .13, 6), gloss("#FF4D6D", { roughness: .3 }), [x, 0, 0], [0, 0, Math.PI / 2])); d.add(mesh(new THREE.CylinderGeometry(.08, .08, .135, 6), plate, [x, 0, 0], [0, 0, Math.PI / 2])) }
        return d }); d.scale.setScalar(el.actCrowd ? .72 : (el.actN || 1) > 1 ? .85 : 1); root.add(d); return d };
      return { a: mk(), b: mk() };
    },
    step(el, st, t, root) {
      const w = st.w, per = 1.4, c = frac(t / per), side = (Math.floor(t / per) + (el.actMirror ? 1 : 0)) % 2;   // the right half press the other arm: neighbours' inner arms never meet
      const press = c < .45 ? easeOut(c / .45) : c < .6 ? 1 : 1 - smooth((c - .6) / .4), effort = c < .45 ? Math.sin(c / .45 * Math.PI) : 0;
      const up = [side ? .15 : press, side ? press : .15];
      arm(el, st, "main", .25, .45 + 2.25 * up[0]); arm(el, st, "off", .25, .45 + 2.25 * up[1]);
      bend(el, "spine", -.05 * effort, 0, (side ? 1 : -1) * MSign(el) * .06 * effort, w); bend(el, "head", -.08 * effort, 0, 0, w);
      el._wrap.scale.y *= 1 - .05 * effort * w; el.eyes = effort > .4 ? "round" : ""; el.blush = Math.max(el.blush || 0, 1 + .6 * effort);
      feet(el, t, per, .1, w, false); wag(el, t, .2, 1.4, w);
      st.a.position.copy(tip(el, "main", root, .55)); st.b.position.copy(tip(el, "off", root, .55));
      if ((el.actN || 1) > 1) { st.a.rotation.y = .9; st.b.rotation.y = -.9 }
      say(el, 5.6, ["💪", "One more!", "Feel the burn 🔥"], t, st, 2);
    },
  },

  /* ---------- yoga, meditation: floating over a mat, breathing, soft lights rising ---------- */
  zen: {
    build(root, el, st) {
      const mat = reuse("yogamat", () => { const mat = new THREE.Group(), m = gloss("#9B6CFF", { roughness: .7, clearcoat: .2 });
      const r = new THREE.Shape(); r.moveTo(-.75, -.42); r.lineTo(.75, -.42); r.quadraticCurveTo(.8, -.42, .8, -.37); r.lineTo(.8, .37); r.quadraticCurveTo(.8, .42, .75, .42); r.lineTo(-.75, .42); r.quadraticCurveTo(-.8, .42, -.8, .37); r.lineTo(-.8, -.37); r.quadraticCurveTo(-.8, -.42, -.75, -.42);
      mat.add(mesh(extrude(r, .025, .01, 2), m, [0, .03, .1], [-Math.PI / 2, 0, 0]));
      mat.add(mesh(new THREE.CylinderGeometry(.08, .08, .84, 20), m, [-.86, .08, .1], [Math.PI / 2, 0, 0]));
      return mat }); root.add(mat); pop(st, mat, 0);
      const orbs = burst(root, i => mesh(new THREE.SphereGeometry(.045, 12, 10), std(["#FFF1B8", "#E2D6FF", "#C9F5E4"][i % 3], { emissive: ["#FFE08A", "#C9B8FF", "#9FEBCF"][i % 3], emissiveIntensity: 1 })), 8, 3);
      return { orbs };
    },
    step(el, st, t, root) {
      const w = st.w, breath = Math.sin(t * TAU / 4);
      el._wrap.position.y += (.3 + .07 * breath) * w; el._wrap.scale.x *= 1 + .025 * breath * w; el._wrap.scale.z *= 1 + .025 * breath * w;
      arm(el, st, "main", .2, 1.2 + .08 * breath); arm(el, st, "off", .2, 1.2 + .08 * breath);
      bend(el, "legL", -.5, 0, .35, w); bend(el, "legR", -.5, 0, -.35, w);                  // cross-legged
      bend(el, "head", .06 - .04 * breath, 0, 0, w); bend(el, "spine", -.03 * breath, 0, 0, w);
      for (let i = 1; i <= 4; i++) bend(el, "tail" + i, .25, 0, 0, w);
      el.eyes = "";
      st.orbs.every(t, .55, V3(Math.sin(t * 2.1) * .9, .35, .3 + .2 * Math.cos(t * 1.7)), V3(0, .45, 0), 0); st.orbs.step(t);
      say(el, 6.4, ["Ommm… 🧘", "So calm.", "Breathe in…"], t, st, 3);
    },
  },

  /* ---------- drinks: champagne coupes; anticipation, raise, clink (sparkles), sip ---------- */
  cheers: {
    build(root, el, st) {
      const g = reuse("coupe", () => { const g = new THREE.Group(), glass = std("#F2FBFF", { roughness: .08, transparent: true, opacity: .62, side: THREE.DoubleSide });
      g.add(mesh(new THREE.CylinderGeometry(.075, .085, .012, 24), glass, [0, .006, 0]));
      g.add(mesh(new THREE.CylinderGeometry(.011, .011, .22, 10), glass, [0, .12, 0]));
      g.add(mesh(new THREE.LatheGeometry([[0, 0], [.04, .01], [.12, .06], [.16, .11], [.165, .12]].map(([x, y]) => new THREE.Vector2(x, y)), 28), glass, [0, .23, 0]));
      g.add(mesh(new THREE.CylinderGeometry(.155, .06, .08, 24), gloss("#FFC94D", { roughness: .08, emissive: "#6B4A00", emissiveIntensity: .35 }), [0, .3, 0]));
      g.add(mesh(new THREE.TorusGeometry(.163, .006, 6, 32), gloss("#FFFFFF"), [0, .35, 0], [Math.PI / 2, 0, 0]));
      g.scale.setScalar(2.0); return g }); root.add(g);
      const bub = burst(root, () => mesh(new THREE.SphereGeometry(.012, 8, 6), std("#FFF6D8", { emissive: "#FFE9A0", emissiveIntensity: .4 })), 10, .8);
      return { g, bub, fx: sparkles(root) };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, c = t % 3.4, friends = (el.actN || 1) > 1, hand = friends ? "off" : "main", other = friends ? "main" : "off", tm = friends ? -MS : MS;  // tm: towards her mouth
      const raise = c < .25 ? -.1 * Math.sin(c / .25 * Math.PI) : c < .65 ? backOut((c - .25) / .4) : c < 1.4 ? 1 : c < 2.4 ? .75 : 1 - smooth((c - 2.4) / .6);
      const clink = c > .5 && c < 1.1 ? Math.sin((c - .5) / .6 * Math.PI) : 0, sip = c > 1.5 && c < 2.4 ? Math.sin((c - 1.5) / .9 * Math.PI) : 0;
      arm(el, st, hand, .55 + .75 * raise - .2 * sip, (.25 + .95 * raise - .45 * sip) * (el.actCrowd ? .75 : 1)); arm(el, st, other, .3, .35);
      bend(el, "spine", -.05 * raise - .1 * sip, 0, (friends ? MS * .14 * clink : -MS * .05 * raise), w); bend(el, "head", -.25 * sip, 0, 0, w);
      el._wrap.position.y += .04 * pulse(c, 3.4, 4) * w; el.eyes = sip > .3 ? "" : "round"; feet(el, t, .8, .15, w);
      const h = tip(el, hand, root, .55); st.g.position.copy(h).add(V3(0, -.04, 0));
      st.g.rotation.z = tm * .5 * sip + (friends ? MS * .3 * clink : 0);               // tip it to her lips; or towards the friend's glass
      if (c > .78 && c < .84 && st.k !== Math.floor(t / 3.4)) { st.k = Math.floor(t / 3.4); const p = h.clone().add(V3(-MS * (friends ? .35 : 0), .6, 0)); for (let i = 0; i < 5; i++) st.fx.emit(t, p, V3((i - 2) * .35, .5, .2), i - 2); if (!el.actIndex) el._say?.("Cheers! 🥂", "") }
      st.bub.every(t, .12, h.clone().add(V3(.04 * Math.sin(t * 9), .45, 0)), V3(0, .35, 0), 0); st.bub.step(t); st.fx.step(t);
    },
  },
  /* ---------- games night: a game-show buzzer on a podium; wind up, slam, it lights up ---------- */
  buzzer: {
    build(root, el, st) {
      const MS = MSign(el), b = reuse("buzzer", () => { const b = new THREE.Group();
        b.add(mesh(new THREE.CylinderGeometry(.17, .23, 1.0, 28), gloss("#6C4CF5", { roughness: .3 }), [0, .5, 0]));
        for (const y of [.12, .78]) b.add(mesh(new THREE.CylinderGeometry(.18 + .06 * (1 - y), .18 + .06 * (1 - y), .05, 28), gloss("#FFD23F", { roughness: .25 }), [0, y, 0]));   // gold bands
        b.add(mesh(new THREE.TorusGeometry(.2, .02, 8, 32), metal("#E1E5EC", .2), [0, 1.0, 0], [Math.PI / 2, 0, 0])); return b });
      b.position.set(MS * .55, 0, 1.15); root.add(b); pop(st, b, 0);
      const ring = mesh(new THREE.TorusGeometry(.175, .018, 8, 32), std("#FFE58A", { emissive: "#000000", own: true }), [0, 1.02, 0], [Math.PI / 2, 0, 0]); b.add(ring);
      const dome = mesh(new THREE.SphereGeometry(.17, 28, 14, 0, TAU, 0, Math.PI / 2), gloss("#FF2D2D", { roughness: .15, emissive: "#000000", own: true }), [0, 1.01, 0]); b.add(dome);
      return { b, dome, ring, fx: sparkles(root, "#FFB0A0") };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, per = 1.9, c = (t + (el.actIndex || 0) * .7) % per;
      const wind = c < .55 ? smooth(c / .55) : 0, slam = c >= .55 && c < .68 ? easeIn((c - .55) / .13) : 0, hit = c >= .68 && c < .95, after = c >= .68 ? 1 - smooth((c - .68) / .6) : 0;
      const raise = c < .55 ? wind : c < .68 ? 1 - slam : 0;
      arm(el, st, "main", .9 - .35 * raise, .35 + 1.35 * raise); arm(el, st, "off", .3, .3 + .4 * after);
      bend(el, "spine", -.12 * raise + .16 * after, 0, -MS * .08 * after, w); bend(el, "head", -.1 * raise + .1 * after, 0, 0, w);
      el._wrap.scale.y *= 1 - .07 * after * w; el.eyes = raise > .3 || hit ? "round" : "";
      st.dome.scale.y = hit ? .62 : 1; st.dome.material.emissive.set(hit ? "#FF3A1A" : "#000000"); st.ring.material.emissive.set(hit ? "#FFD84D" : "#000000");
      if (hit && !st.hit) { st.hit = true; const p = toRoot(root, st.dome, V3(0, .2, 0)); for (let i = 0; i < 5; i++) st.fx.emit(t, p, V3((i - 2) * .45, .7, .2), i - 2); el._say?.(["!", "I know it!", "Buzz! 🔴"][Math.floor(t / per) % 3], "") }
      if (!hit) st.hit = false; feet(el, t, per / 2, .2 * after, w); st.fx.step(t);
    },
  },

  /* ---------- views: a selfie together; say cheese, silly faces, the flash ---------- */
  selfie: {
    build(root, el, st) {
      if (el.actIndex) return {};
      const r = new THREE.Shape(); r.moveTo(-.1, -.2); r.lineTo(.1, -.2); r.quadraticCurveTo(.12, -.2, .12, -.18); r.lineTo(.12, .18); r.quadraticCurveTo(.12, .2, .1, .2); r.lineTo(-.1, .2); r.quadraticCurveTo(-.12, .2, -.12, .18); r.lineTo(-.12, -.18); r.quadraticCurveTo(-.12, -.2, -.1, -.2);
      const p = reuse("phone", () => { const p = new THREE.Group(); p.add(mesh(extrude(r, .02, .01, 2), gloss("#EDE8FF", { roughness: .2 })));
        p.add(mesh(new THREE.BoxGeometry(.08, .08, .012), gloss("#1F1B2E"), [.04, .13, -.017])); return p });
      const flash = mesh(new THREE.SphereGeometry(.018, 10, 8), std("#ffffff", { emissive: "#000000", own: true }), [-.03, .15, -.022]); p.add(flash);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex("glow", 64, 64, (g) => { const r2 = g.createRadialGradient(32, 32, 0, 32, 32, 32); r2.addColorStop(0, "rgba(255,255,255,1)"); r2.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r2; g.fillRect(0, 0, 64, 64) }), transparent: true, depthWrite: false }));
      glow.scale.setScalar(.001); p.add(glow); glow.position.set(-.03, .15, -.05);
      p.scale.setScalar(1.7); root.add(p); pop(st, p, 0);
      const stick = mesh(GEO.stick ??= new THREE.CylinderGeometry(.018, .018, 1, 8).translate(0, .5, 0), metal("#2A2733", .35)); root.add(stick); pop(st, stick, 0);
      return { p, flash, glow, stick };
    },
    step(el, st, t, root) {
      const MS = MSign(el), w = st.w, c = t % 2.6, shot = Math.floor(t / 2.6), f = c > 1.7 && c < 1.85, pose = shot % 3;
      const lean = (el.actN || 1) > 1 ? MS : 0;                            // lean in towards each other
      bend(el, "spine", -.03, 0, lean * .12, w); bend(el, "head", -.06, 0, (pose === 1 ? 1 : -1) * MS * .22 * smooth(c / .4), w);
      el.eyes = pose === 2 ? "round" : ""; wag(el, t, .3, 1.2, w);
      if (st.p) {
        arm(el, st, "off", 1.35, 1.25); arm(el, st, "main", .4, 1.2 + .5 * (pose === 0 ? Math.sin(t * 9) * .5 + .5 : 0));
        const m = mouth(el, root), h = tip(el, "off", root, .5), P = m.clone().add(V3(-MS * 1.0, 1.15 + .03 * Math.sin(t * 2), .75));
        stretch(st.stick, h, P.clone().add(V3(0, -.12, -.03)));
        st.p.position.copy(P); st.p.lookAt(m.clone().add(V3(-MS * ((el.actN || 1) > 1 ? 1.4 : 0), .5, 0)).applyMatrix4(root.matrixWorld));
        st.flash.material.emissive.set(f ? "#ffffff" : "#000000"); st.glow.scale.setScalar(f ? 1.2 : .001);
        if (c < .1 && !st.s) { st.s = true; el._say?.(["Say cheese! 📸", "One more!", "Silly face!"][pose], "") } if (c > .5) st.s = false;
      } else { arm(el, st, "main", .4, 1.4 + .5 * (pose === 0 ? Math.sin(t * 9) * .5 + .5 : 0)); arm(el, st, "off", .3, .35 + 1.2 * (pose === 1 ? 1 : 0)) }
      el._wrap.position.y += f ? .05 : 0;
    },
  },
};

/* ---------- the painting: painterly strokes for a sky, a sun, a hill and a flower ---------- */
const PLAN = [
  { c: "#8EC9FF", w: .13, d: 2.0, p: [[.08, .1], [.92, .1], [.08, .2], [.92, .2], [.08, .3], [.92, .3], [.08, .42], [.92, .42]] },
  { c: "#FFD23F", w: .07, d: .9, p: Array.from({ length: 14 }, (_, i) => { const a = i / 13 * TAU * 1.6, r = .02 + .05 * i / 13; return [.72 + r * Math.cos(a), .2 + r * Math.sin(a) * 1.2] }) },
  { c: "#7BD389", w: .17, d: 1.3, p: [[.02, .8], [.25, .66], [.5, .62], [.75, .68], [.98, .78], [.98, .92], [.02, .92]] },
  { c: "#3FA34D", w: .035, d: .45, p: [[.34, .86], [.33, .62]] },
  { c: "#FF5D8F", w: .075, d: 1.0, p: Array.from({ length: 11 }, (_, i) => { const a = i / 10 * TAU; return [.33 + .07 * Math.cos(a), .56 + .075 * Math.sin(a)] }) },
  { c: "#FFD23F", w: .06, d: .3, p: [[.325, .56], [.335, .565]] },
];
const PAINT_T = PLAN.reduce((a, s) => a + s.d, 0);
function paintTo(g, W, H, prog) {
  g.globalAlpha = 1; g.fillStyle = "#FBF6EC"; g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(120,100,70,.05)"; for (let i = 0; i < 90; i++) g.fillRect((i * 53) % W, (i * 97) % H, 2, 2);    // canvas weave
  g.lineCap = g.lineJoin = "round";
  let acc = 0, cur = { u: .5, v: .5, color: PLAN[0].c };
  for (const s of PLAN) {
    const f = clamp((prog * PAINT_T - acc) / s.d); acc += s.d; if (f <= 0) break;
    const pts = s.p, seg = pts.length - 1, upto = f * seg, path = [pts[0]];
    for (let i = 1; i <= Math.ceil(upto); i++) { const k = Math.min(1, upto - (i - 1)), [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; path.push([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]); cur = { u: path.at(-1)[0], v: path.at(-1)[1], color: s.c } }
    if (s.c === "#7BD389" && f > .7) { g.globalAlpha = .9; g.fillStyle = s.c; g.beginPath(); g.moveTo(pts[0][0] * W, pts[0][1] * H); pts.forEach(([x, y]) => g.lineTo(x * W, y * H)); g.fill() }
    for (let b = -3; b <= 3; b++) {                                        // bristles: thin parallel strokes, slightly uneven
      g.strokeStyle = s.c; g.globalAlpha = .38 + .1 * ((b + 7) % 3); g.lineWidth = s.w * W / 4.5; g.beginPath();
      path.forEach(([x, y], i) => { const o = b * s.w * W / 8 + Math.sin(i * 1.7 + b) * 1.2; i ? g.lineTo(x * W + o * .3, y * H + o) : g.moveTo(x * W + o * .3, y * H + o) }); g.stroke();
    }
    g.globalAlpha = .55; g.lineWidth = s.w * W * .75; g.beginPath(); path.forEach(([x, y], i) => i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)); g.stroke();
  }
  g.globalAlpha = 1; return cur;
}

/* which activity fits a night */
export function actFor(ev) {
  const c = ev?.cat, n = (ev?.name || "").toLowerCase();
  if (c === "fitness" && /yoga|meditat|sound bath|breath|reiki|pilates/.test(n)) return "zen";
  return { classical: "violin", food: "spaghetti", art: "paint", jazz: "sax", music: "guitar", comedy: "laugh", theater: "clap", museum: "museum",
    sports: "foam", fitness: "lift", drinks: "cheers", games: "buzzer", views: "selfie" }[c] || null;   // talk → her "idea" pose, social → a dance
}
