/* Amy's T-rex rage: poke her too often and (half the time) she turns into a cartoon T-rex in her own colour,
   roars, stomps and flails her tiny arms for 10 seconds, then poofs back, a little embarrassed.
   buildRex(color) makes the model once per Amy; rexStep(R, rt) poses it at rt seconds into the rage and
   returns what the caller should do (hide Amy, shake the camera, buzz the phone).
   The rex faces -x (head) to +x (tail), feet on y = 0; the caller turns it toward the camera. */
import * as THREE from "three";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const backOut = x => { x = Math.min(1, Math.max(0, x)); const c = 1.9; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2 };
const SPH = new THREE.SphereGeometry(1, 28, 20);
const CONE = new THREE.ConeGeometry(1, 1, 14).translate(0, .5, 0);          // base at y = 0, tip at y = 1
const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .5, metalness: 0, ...o });
const blob = (mat, p, s, r = [0, 0, 0]) => { const m = new THREE.Mesh(SPH, mat); m.position.set(...p); m.scale.set(...s); m.rotation.set(...r); return m };
const cone = (mat, p, r, h, rot = [0, 0, 0]) => { const m = new THREE.Mesh(CONE, mat); m.position.set(...p); m.scale.set(r, h, r); m.rotation.set(...rot); return m };
function capsule(mat, a, b, r) {
  const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(.001, d.length()), 6, 14), mat);
  m.position.copy(a).add(b).multiplyScalar(.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return m;
}
const pointCone = (m, dir) => m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());

let RAWR_TEX = null;
function rawrTex() {
  if (RAWR_TEX) return RAWR_TEX;
  const c = document.createElement("canvas"); c.width = 512; c.height = 220; const g = c.getContext("2d");
  g.translate(256, 118); g.rotate(-.08); g.font = "900 150px 'Arial Black', Impact, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  g.lineWidth = 34; g.strokeStyle = "#2A0D14"; g.strokeText("RAWR!", 0, 0);
  g.lineWidth = 18; g.strokeStyle = "#ffffff"; g.strokeText("RAWR!", 0, 0);
  const gr = g.createLinearGradient(0, -70, 0, 70); gr.addColorStop(0, "#FFD23F"); gr.addColorStop(.55, "#FF7A1A"); gr.addColorStop(1, "#E8322A");
  g.fillStyle = gr; g.fillText("RAWR!", 0, 0);
  RAWR_TEX = new THREE.CanvasTexture(c); RAWR_TEX.colorSpace = THREE.SRGBColorSpace; return RAWR_TEX;
}

export function buildRex(color) {
  const c = new THREE.Color(color), white = new THREE.Color("#ffffff");
  const skin = M(c.clone()), belly = M(c.clone().lerp(white, .55), { roughness: .6 }), dark = M(c.clone().multiplyScalar(.58)),
    mouth = M("#6E1835", { roughness: .7 }), tongue = M("#FF6F91", { roughness: .45 }), tooth = M("#FFFDF4", { roughness: .3 }),
    eyeW = M("#ffffff", { roughness: .15 }), iris = M("#FFC21A", { roughness: .3 }), pupil = M("#141018", { roughness: .2 }), claw = M("#F4E6BC", { roughness: .4 });
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const P = { body, skin, arms: [], legs: [], tail: [] };

  // torso and belly, leaning forward toward the head
  const TC = V(0, 1.45, 0), TR = [.62, .8, .58], TA = .5;
  body.add(blob(skin, [TC.x, TC.y, TC.z], TR, [0, 0, TA]));
  body.add(blob(belly, [-.17, 1.38, .21], [.44, .62, .42], [0, 0, TA]));
  // spikes down the back: points on the torso's outline, pointing out of it
  for (const [u, s] of [[105, .12], [78, .13], [50, .12], [22, .1]]) {
    const a = u * Math.PI / 180, lx = Math.cos(a) * TR[0] * .93, ly = Math.sin(a) * TR[1] * .93;
    const p = V(lx, ly, 0).applyAxisAngle(V(0, 0, 1), TA).add(TC), n = V(Math.cos(a) / TR[0], Math.sin(a) / TR[1], 0).applyAxisAngle(V(0, 0, 1), TA);
    const k = cone(dark, [p.x, p.y, p.z], s * .75, s * 1.5); pointCone(k, n); body.add(k);
  }
  // neck
  body.add(blob(skin, [-.43, 2.05, 0], [.33, .5, .34], [0, 0, .75]));
  for (const [x, y] of [[-.2, 2.42], [-.05, 2.25]]) { const k = cone(dark, [x, y, 0], .08, .16); pointCone(k, V(.7, 1, 0)); body.add(k) }

  // head on a pivot at the top of the neck
  const head = new THREE.Group(); head.position.set(-.6, 2.42, 0); body.add(head); P.head = head;
  head.add(blob(skin, [-.3, .1, 0], [.62, .36, .44], [0, 0, -.08]));
  head.add(blob(skin, [.02, .2, 0], [.38, .38, .4]));
  head.add(blob(mouth, [-.36, -.1, 0], [.5, .13, .34]));
  head.add(blob(mouth, [-.02, -.14, 0], [.3, .22, .3]));                       // throat, seen when the jaw drops
  for (let i = 0; i < 9; i++) {                                                // upper teeth around the snout
    const f = -1.35 + 2.7 * i / 8, x = -.36 - .47 * Math.cos(f), z = .31 * Math.sin(f);
    head.add(cone(tooth, [x, -.12, z], .036, .12, [Math.PI, 0, 0]));
  }
  for (const s of [1, -1]) {
    head.add(blob(eyeW, [-.16, .36, .33 * s], [.15, .15, .15]));
    head.add(blob(iris, [-.2, .37, .43 * s], [.1, .1, .05]));
    head.add(blob(pupil, [-.22, .37, .47 * s], [.06, .07, .03]));
    head.add(blob(eyeW, [-.25, .42, .49 * s], [.025, .025, .015]));
    head.add(capsule(dark, V(-.34, .47, .34 * s), V(-.02, .61, .34 * s), .045));   // angry brow, low at the snout
    head.add(blob(pupil, [-.9, .2, .1 * s], [.04, .03, .04]));                     // nostril
  }
  // the jaw, hinged at the back of the head
  const jaw = new THREE.Group(); jaw.position.set(.12, -.1, 0); head.add(jaw); P.jaw = jaw;
  jaw.add(blob(skin, [-.46, -.08, 0], [.56, .14, .37], [0, 0, .05]));
  jaw.add(blob(mouth, [-.44, -.01, 0], [.5, .07, .31]));                       // floor of the mouth
  jaw.add(blob(tongue, [-.42, .03, 0], [.36, .06, .22]));
  for (let i = 0; i < 7; i++) {
    const f = -1.2 + 2.4 * i / 6, x = -.46 - .45 * Math.cos(f), z = .29 * Math.sin(f);
    jaw.add(cone(tooth, [x, .03, z], .03, .09));
  }

  // tiny arms
  for (const s of [1, -1]) {
    const arm = new THREE.Group(); arm.position.set(-.33, 1.72, .4 * s); body.add(arm); P.arms.push(arm);
    arm.add(capsule(skin, V(0, 0, 0), V(-.06, -.22, .04 * s), .07));
    arm.add(capsule(skin, V(-.06, -.22, .04 * s), V(-.26, -.25, .05 * s), .06));
    for (const dz of [-.03, .03]) arm.add(cone(claw, [-.3, -.25, .05 * s + dz], .022, .08, [0, 0, Math.PI / 2]));
  }
  // chunky legs on a hip pivot
  for (const s of [1, -1]) {
    const leg = new THREE.Group(); leg.position.set(.28, 1.18, .36 * s); body.add(leg); P.legs.push(leg); leg.userData.y = 1.18;
    leg.add(blob(skin, [-.02, -.12, 0], [.36, .5, .32], [0, 0, .25]));
    leg.add(capsule(skin, V(.02, -.45, 0), V(.12, -.95, 0), .13));
    leg.add(blob(skin, [-.1, -1.08, 0], [.34, .11, .2]));
    for (const dz of [-.11, 0, .11]) leg.add(cone(claw, [-.42, -1.1, dz], .045, .13, [0, 0, Math.PI / 2]));
  }
  // tail: a chain, so it can curl and whip
  let parent = body, at = V(.55, 1.2, 0);
  [.42, .36, .3, .24, .18, .13, .09].forEach((r, i) => {
    const seg = new THREE.Group(); seg.position.copy(at); seg.rotation.z = .12; parent.add(seg); P.tail.push(seg);
    seg.add(blob(skin, [0, 0, 0], [r * 1.15, r * .9, r * .95]));
    if (i < 6) seg.add(cone(dark, [0, r * .8, 0], r * .3, r * .55));
    parent = seg; at = V(r * .85, .03, 0);
  });
  parent.add(cone(skin, [.06, 0, 0], .085, .25, [0, 0, -Math.PI / 2]));

  // puff of smoke for the change (not scaled with the rex)
  const poof = new THREE.Group(), puffMat = M("#FFFFFF", { roughness: .9, transparent: true, opacity: 1, depthWrite: false });
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, p = blob(puffMat, [0, 0, 0], [1, 1, 1]); p.userData = { a, r: .5 + (i % 3) * .14, y: (i % 4) * .28 - .3 }; poof.add(p) }
  poof.visible = false; P.puffMat = puffMat;
  // dust at the feet when it stomps
  P.dust = Array.from({ length: 10 }, () => { const d = blob(M("#F3EDE2", { roughness: 1, transparent: true, opacity: .5, depthWrite: false }), [0, 0, 0], [.1, .1, .1]);
    d.visible = false; root.add(d); return { m: d, t0: -9 } });
  // "RAWR!" over its head
  const rawr = new THREE.Sprite(new THREE.SpriteMaterial({ map: rawrTex(), transparent: true, depthWrite: false, depthTest: false }));
  rawr.visible = false; rawr.renderOrder = 10; root.add(rawr); P.rawr = rawr;

  root.visible = false;
  return { root, poof, P, cyc: -1, step: -1 };
}

/* rt: seconds since the change began. Returns { hideAmy, shake, buzz, done }. */
export function rexStep(R, rt) {
  const P = R.P, out = { hideAmy: rt > .2 && rt < 9.78, shake: 0, buzz: null, done: rt > 10.3 };
  // poof in and out
  const puffAt = rt < 5 ? rt : rt - 9.45, pk = puffAt / .6;
  R.poof.visible = pk > 0 && pk < 1;
  if (R.poof.visible) {
    P.puffMat.opacity = 1 - sm((pk - .35) / .65);
    for (const p of R.poof.children) { const r = p.userData.r * (.6 + .9 * sm(pk)), s = .42 * sm(pk * 2.5) * (1 - .35 * pk);
      p.position.set(Math.cos(p.userData.a) * r, 1.25 + p.userData.y + .5 * pk, Math.sin(p.userData.a) * r * .6); p.scale.setScalar(Math.max(.001, s)) }
  }
  const grow = backOut((rt - .2) / .45), shrink = 1 - sm((rt - 9.55) / .22);
  R.root.visible = rt > .2 && rt < 9.78;
  R.root.scale.setScalar(Math.max(.001, Math.min(grow, shrink)) * (R.size || 1));

  // rage: roar (1.1 s), then four stomps (1.7 s), on repeat
  const live = rt > .55 && rt < 9.25, c = (rt - .55) % 2.8, cyc = Math.floor((rt - .55) / 2.8);
  let jaw = .1, pitch = 0, yaw = 0, lean = 0, bob = 0, arms = .25, lift = [0, 0];
  if (live && c < 1.1) {
    const k = c < .22 ? sm(c / .22) : c < .88 ? 1 : 1 - sm((c - .88) / .22);
    jaw = .1 + .75 * k + .04 * Math.sin(rt * 45) * k; pitch = -.5 * k; lean = -.14 * k; arms = 1;
    if (c > .15 && c < .9) out.shake = .05;
    if (cyc !== R.cyc) { R.cyc = cyc; out.buzz = [90, 40, 90, 40, 240]; R.rawrAt = rt }
  } else if (live) {
    const u = (c - 1.1) / 1.7, step = Math.floor(u * 4), f = (u * 4) % 1, side = step % 2;
    lift[side] = f < .6 ? Math.sin(f / .6 * Math.PI) : 0;
    bob = -.05 * (f > .6 ? Math.sin((f - .6) / .4 * Math.PI) : 0);
    yaw = .38 * Math.sin(rt * 9); jaw = .22 + .22 * Math.abs(Math.sin(rt * 11)); pitch = .06 * Math.sin(rt * 9); arms = .7;
    const id = cyc * 4 + step;
    if (f > .6 && R.step !== id) {                                          // slam: dust and a jolt
      R.step = id; out.shake = .04; out.buzz = [35];
      const foot = P.legs[side], fx = foot.position.x - .25, fz = foot.position.z;
      P.dust.forEach((d, i) => { if (i % 2 === side) { d.t0 = rt; d.m.userData.p = V(fx + .1, .04, fz); d.m.userData.v = V(Math.cos(i * 1.7) * .7, .2 + (i % 3) * .1, Math.sin(i * 1.7) * .45 + .2) } });
    }
  } else if (rt >= 9.25) {                                                  // out of steam
    const k = sm((rt - 9.25) / .3); jaw = .1 + .1 * (1 - k); pitch = .12 * k; lean = .06 * k;
  }

  // pose it
  P.body.rotation.z = lean; P.body.position.y = bob;
  P.head.rotation.set(0, yaw, pitch);
  P.jaw.rotation.z = jaw;
  P.arms.forEach((a, i) => { a.rotation.z = .2 + Math.sin(rt * (arms > .9 ? 22 : 14) + i * Math.PI) * .55 * arms; a.rotation.x = Math.sin(rt * 17 + i) * .25 * arms });
  P.legs.forEach((l, i) => { l.rotation.z = -.55 * lift[i]; l.position.y = l.userData.y + .22 * lift[i] });
  P.tail.forEach((s, i) => { s.rotation.y = (live ? .28 : .08) * Math.sin(rt * (live ? 7 : 2) - i * .55); s.rotation.z = .12 + .04 * Math.sin(rt * 3 - i * .4) });
  R.root.rotation.y = R.face + (live ? .16 * Math.sin(rt * 1.6) : 0);

  // RAWR! pops up over its head, floats and fades
  const ra = rt - (R.rawrAt ?? -9);
  P.rawr.visible = ra >= 0 && ra < 1.1;
  if (P.rawr.visible) {
    const s = backOut(ra / .25); P.rawr.scale.set(1.5 * s, .64 * s, 1);
    P.rawr.position.set(-.9, 3.35 + .35 * ra, .2); P.rawr.material.opacity = 1 - sm((ra - .7) / .4);
  }
  // dust puffs
  for (const d of P.dust) {
    const a = rt - d.t0, on = a >= 0 && a < .6; d.m.visible = on; if (!on) continue;
    d.m.position.copy(d.m.userData.p).addScaledVector(d.m.userData.v, a); d.m.scale.setScalar(.05 + .13 * sm(a / .6));
    d.m.material.opacity = .55 * (1 - sm(a / .6));
  }
  return out;
}
