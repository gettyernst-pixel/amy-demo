/* =====================================================================
   <amy-mascot pose="idle"> : Amy, modelled, rigged and animated in Blender
   (source: mascot/amy.blend, exported to mascot/amy.glb) and played here
   with Three.js.

   Clips made in Blender: idle, wave, walk, think, cheer, idea, present.
   App poses map onto them; switching pose cross-fades the clips smoothly.
   Done live on top of the clips:
     - blinking at random moments, and round "thinking" eyes for think
     - turning towards your finger or cursor
     - tap moods: taps 1-3 she says hi, then she slowly gets annoyed (4-6 unimpressed,
       7-9 annoyed, 10+ sulks with her back turned); leave her alone and she calms down
     - walkin: walks in from the side, turns to you, sits and waves
     - excited: bouncing cheer with heart eyes (someone was found)
   Skits (made in Blender, played once): skit_toot_L/R, skit_highfive_L/R, skit_boop_L/R
   (L = the Amy on the left, facing right; R = the Amy on the right).
   Set from code: el.eyes = "round" (dizzy/surprised eyes), el.turn = radians (turn around, e.g. Math.PI shows her back),
   el.blush = 0 no blush (default), 1-2 blushing (fades in), e.g. the moment two Amys connect.
   Looks: color="#hex" tints her body, hat="party|crown|beanie|flower|bow|halo|sprout"
   puts a hat on her head (built here, it follows her head as she moves).
   Blush cheeks and slightly bigger eyes make her cuter.
   Each Amy only uses the graphics chip while on screen (phones allow ~16).
   Falls back to a still picture if the phone can't do 3D.
   ===================================================================== */
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { clone as cloneSkinned } from "./vendor/addons/utils/SkeletonUtils.js";
import { ACTS, actFor, prepare, finish, warmUp, prebuild, release } from "./acts.js?v=2026-12-07-215844";
import { loadRex, buildRex, paint as paintRex, startRex, rexStep } from "./rex.js?v=2026-12-07-223314";
window.AmyActFor = actFor;   // for the app: which activity fits a night

const RM = matchMedia("(prefers-reduced-motion: reduce)");
const FALLBACK = { idle:"idle", calm:"idle", wave:"welcome", walkin:"welcome", walk:"welcome", think:"research", idea:"idea", cheer:"completed", present:"result" };
// app pose -> Blender clip, speed, loop?
const CLIP = { idle:["idle",1,true], calm:["idle",.7,true], wave:["wave",1,true], walk:["walk",1,true], walkin:["walk",1,true],
               think:["think",1,true], idea:["idea",1,false], cheer:["cheer",1,true], present:["present",1,true], excited:["cheer",1.2,true], spin:["walk",1.6,true], sad:["sad",1,true],
               greet:["greet",1,true], zoomies:["zoomies",1,false] };
FALLBACK.excited = "completed"; FALLBACK.sad = "idle"; FALLBACK.greet = "welcome"; FALLBACK.zoomies = "completed"; FALLBACK.spin = "completed";
const LIME = "#C4E33C";   // her colour in Blender
export const HATS = ["none","party","crown","beanie","flower","bow","halo","sprout"];
const FADE = .35;
const SPIN = { T:3.4, N:3, R:1, CX:.35 };   // swing: 3 turns in 3.4 s, 1 unit from a centre between them (close enough that the linked arms overlap)
const ARM_LINK = [.48, 1.3], ARM_FREE = [0, -2.8];   // spin: right arm out to the side (a little back, so both hands meet) to hook the partner's, left arm up in the air (bone's own x, z)
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _eu = new THREE.Euler();
const HOT = new THREE.Color("#FF6A1F");   // her glow as she charges up into a T-rex
const FOV = 30;   // her framing inside her box
const PAD = { l:.26, r:.26, t:.34, b:.1 };   // the drawing reaches this far past her box (share of its size), so a tail, a jump or a tall hat is never cut off

/* ---------- Load the model once, share it ---------- */
let MODEL = null;
const MODEL_VERSION = "2026-12-06-greet";   // bump after every Blender export, so phones never keep an old copy of Amy
const loadModel = () => MODEL ||= new Promise((res, rej) => new GLTFLoader().load(new URL("./mascot/amy.glb?v=" + MODEL_VERSION, import.meta.url).href, res, undefined, rej));

/* ---------- The element ---------- */
class AmyMascot extends HTMLElement {
  static get observedAttributes(){ return ["pose","color","hat"] }
  constructor(){
    super();
    this.attachShadow({mode:"open"}).innerHTML = `<style>:host{display:block;position:relative;line-height:0;touch-action:manipulation;container-type:inline-size}img{width:100%;height:100%;display:block;object-fit:contain}canvas{position:absolute;left:-${PAD.l*100}%;top:-${PAD.t*100}%;width:${(1+PAD.l+PAD.r)*100}%;height:${(1+PAD.t+PAD.b)*100}%;display:block;pointer-events:none}
      .say{position:absolute;left:50%;top:6%;z-index:2;transform:translate(-50%,-100%) scale(.5);opacity:0;pointer-events:none;white-space:nowrap;
        background:#fff;color:#1A1323;font:800 clamp(11px,7.5cqw,17px)/1.2 "Bricolage Grotesque","Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.01em;
        padding:.45em .85em;border-radius:1em;box-shadow:0 6px 18px rgba(0,0,0,.18);transition:transform .35s cubic-bezier(.2,1.4,.4,1),opacity .2s}
      .say.on{opacity:1;transform:translate(-50%,-100%) scale(1)}
      .say:after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-top-color:inherit;border-bottom:0}
      .say{border-color:#fff}.say.meh{background:#F1ECE4;border-color:#F1ECE4}.say.mad{background:#FF5A5F;color:#fff;border-color:#FF5A5F}.say.sulk{background:#2B2140;color:#fff;border-color:#2B2140}
      .say.yell{background:#CDEB3E;border-color:#CDEB3E;font-size:clamp(13px,9cqw,21px);animation:yell .11s linear infinite}
      @keyframes yell{0%{translate:-1.5px 0}33%{translate:1.5px -1px}66%{translate:-1px 1px}100%{translate:1px 0}}</style><div class="say" part="say"></div>`;
    this._pose = "idle";
  }
  get pose(){ return this._pose }
  get lift(){ return this._lift || 0 }
  set lift(v){ this._lift = v; this._resize() }        // raise the scene inside her box (world units): room for props on the floor in front
  get spinX(){ return SPIN.CX + (this.spinPhase ? SPIN.R : -SPIN.R) }   // where the swing puts her at the start (world units)
  setPose(p){ this.setAttribute("pose", p); return this }
  attributeChangedCallback(n, o, v){
    if (o === v) return;
    if (n !== "pose"){ this._applyLook(); return }
    this._pose = v || "idle"; this._t0 = performance.now()/1000;
    if (this._img) this._img.src = `mascot/${FALLBACK[this._pose]||"idle"}.webp`;
    if (this._mixer) this._play(true);
  }
  connectedCallback(){
    this._pose = this.getAttribute("pose") || "idle"; this._t0 = performance.now()/1000;
    this._look = 0; this._lookS = 0; this._hop = -9; this._blinkAt = 1.2 + Math.random()*2.5; this._blink = -9; this._eyeMix = this._pose==="think" ? 1 : 0;
    this._io = new IntersectionObserver(es => { this._visible = es[0].isIntersecting;
      if (this._visible){ clearTimeout(this._off); this._gl(); this._loop() } else { clearTimeout(this._off); this._off = setTimeout(()=>this._release(), 1200) } });
    this._io.observe(this);
    this._ro = new ResizeObserver(()=>this._resize()); this._ro.observe(this);
    this._onMove = e => { const r = this.getBoundingClientRect(); if (!r.width) return; this._look = Math.max(-1, Math.min(1, (e.clientX-(r.left+r.width/2))/(innerWidth*.5))) };
    addEventListener("pointermove", this._onMove, {passive:true});
    this._onDown = () => this._react(); this.addEventListener("pointerdown", this._onDown);
    this._onVis = () => { if (!document.hidden) this._loop() }; document.addEventListener("visibilitychange", this._onVis);
  }
  /* ---------- tap moods: friendly at first, then slowly annoyed ---------- */
  _react(){
    const t = performance.now()/1000;
    const btn = this.closest("button");
    if ((btn && !btn.dataset.react) || (this._pose.startsWith("skit_") && !this._pose.startsWith("skit_dance"))) { this._hop = t; return }   // e.g. the tap screen (tapping starts the search), or mid-skit
    if (this._rex) { navigator.vibrate?.(15); return }                       // already a T-rex: it's busy raging
    const L = LINES[this.getAttribute("lines")] || LINES.normal;             // e.g. lines="out" when you're out of taps
    if (this._baseBlush === undefined) this._baseBlush = this.blush ?? 0;
    const n = this._taps = (this._taps || 0) + 1;
    clearTimeout(this._calmT); this._calmT = setTimeout(() => this._calm(), 3500);
    navigator.vibrate?.(n > 6 ? [25, 30, 25] : 12);
    if (n === 4) this._prepRex();                                            // getting annoyed: have the T-rex ready, just in case
    if (n === 7 && !RM.matches && this._rexR && (window.REX_TEST || Math.random() < .5)) { this._startRex(t); return }   // poked too often: half the time, T-rex rage (REX_TEST: testing only)
    if (this.mood === "sulk" && n > 10) { this._shake = t; this._say(L.sulk[(n - 11) % L.sulk.length], "sulk"); return }   // ignoring you
    this._hop = t;
    if (n <= 3) { this.mood = ""; this.turn = 0; this._flashWave(); this._say(L.hey[n - 1], "") }
    else if (n <= 6) { this.mood = "meh"; this.turn = .35; this._shake = t; this._say(L.meh[n - 4], "meh") }
    else if (n <= 9) { this.mood = "mad"; this.turn = .9; this.blush = 2.2; this._shake = t; this._say(L.mad[n - 7], "mad") }
    else { this.mood = "sulk"; this.turn = Math.PI; this.blush = 2.4; this._say("Hmph. 😤", "sulk") }
  }
  /* T-rex rage (rex.js): she charges up, explodes into a T-rex in her own colour, it rages for 10 seconds,
     then she's back, dizzy and a bit embarrassed */
  _prepRex(){
    if (this._rexR || this._rexP || !this._scene) return;
    this._rexP = loadRex().then(g => {
      if (!this._scene || !this._plush || this._rexR) return;
      const R = buildRex(g, this._plush); this._scene.add(R.root, R.fx); this._rexR = R;
      try { const r = this._r; if (r) Promise.resolve(r.compileAsync ? r.compileAsync(this._scene, this._cam) : r.compile(this._scene, this._cam)).catch(() => {}) } catch (e) {}   // its shaders compile now, not at the bang
    }).catch(() => {}).finally(() => { this._rexP = null });
  }
  _startRex(t){
    const R = this._rexR;
    clearTimeout(this._calmT); this._hush(); this.mood = "mad"; this.turn = 0;
    if (R.hex !== this._plush.color.getHexString()) paintRex(R, this._plush);   // she changed colour since
    startRex(R, this._wx || 0, this._bodyBox ? this._bodyBox.max.y : 2.2);
    this._rex = { t0: t };
    if (this._act){ this._act.root.visible = false; this._act.st?._attached?.forEach(o => o.visible = false) }   // props hide while she rages
    this._say("Grrr…", "mad");
  }
  _rexBack(t){                                           // she's Amy again
    this._rex.back = true;
    if (this._act){ this._act.root.visible = true; this._act.st?._attached?.forEach(o => o.visible = true) }
    this._taps = 0; this.mood = ""; this.turn = 0;
    if (this._baseBlush === undefined) this._baseBlush = this.blush ?? 0;
    this.blush = 2.4; this._hop = t; this._say("Oops… sorry 😳", "");
    clearTimeout(this._calmT); this._calmT = setTimeout(() => this._calm(), 3400);
  }
  _endRex(t){
    const R = this._rexR; if (!R || !this._rex) return;
    if (!this._rex.back) this._rexBack(t);
    R.root.visible = false; R.fx.visible = false;
    this._rex = null; this._model.visible = true; this._shadow.scale.set(1, 1, 1);
    this._plush.emissive?.setRGB(0, 0, 0);
    const L = this._lights; L.key.intensity = L.k; L.key.color.copy(L.kc); L.hemi.intensity = L.h;
  }
  _flash(k){                                             // the whole screen flashes white-hot from where she is
    const r = this.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height*.55, f = document.createElement("div");
    f.style.cssText = `position:fixed;inset:0;z-index:2147483646;pointer-events:none;background:radial-gradient(circle at ${x}px ${y}px,#fff 0,#fff 16%,rgba(255,238,205,.94) 36%,rgba(255,176,96,.6) 68%,rgba(255,120,60,.35) 100%)`;
    document.body.append(f);
    f.animate([{ opacity:k }, { opacity:k, offset:.12 }, { opacity:0 }], { duration:560, easing:"ease-out" }).onfinish = () => f.remove();
    setTimeout(() => f.remove(), 1000);
  }
  _kick(k){                                              // the whole screen jolts
    const el = this.closest(".screen") || this, a = 11*k, kf = [];
    for (let i = 0; i < 9; i++){ const d = a*(1 - i/9); kf.push({ transform:`translate(${(i%2 ? -1 : 1)*d*(.7 + .3*Math.sin(i*2.3))}px,${Math.cos(i*1.9)*d*.6}px)` }) }
    kf.push({ transform:"none" }); el.animate(kf, { duration:Math.round(380 + 160*k), easing:"linear" });
  }
  _calm(){
    const was = this.mood; this._taps = 0; this.mood = ""; this.turn = 0;
    if (this._baseBlush !== undefined) { this.blush = this._baseBlush; this._baseBlush = undefined }
    if (was === "sulk") { this._hop = performance.now()/1000; this._say("…fine. Hi again.", "") }
  }
  _flashWave(){
    if (this._pose === "wave") return;
    this._restore ??= this._pose; this.setAttribute("pose", "wave");
    clearTimeout(this._waveT); this._waveT = setTimeout(() => { if (this._pose === "wave" && this._restore) this.setAttribute("pose", this._restore); this._restore = null }, 1700);
  }
  _hush(){ clearTimeout(this._sayT); this.shadowRoot.querySelector(".say")?.classList.remove("on") }   // close any speech bubble now
  _say(text, kind){
    const b = this.shadowRoot.querySelector(".say"); b.textContent = text; b.className = "say " + kind;
    void b.offsetWidth; b.classList.add("on");
    clearTimeout(this._sayT); this._sayT = setTimeout(() => b.classList.remove("on"), 1700);
  }
  disconnectedCallback(){
    clearTimeout(this._off); this._release();
    this._ro?.disconnect(); this._io?.disconnect();
    removeEventListener("pointermove", this._onMove); document.removeEventListener("visibilitychange", this._onVis);
  }
  _fallback(){ if (this._img) return; this._img = document.createElement("img"); this._img.alt = ""; this._img.src = `mascot/${FALLBACK[this._pose]||"idle"}.webp`; this.shadowRoot.append(this._img) }
  async _gl(){
    if (this._r || this._img || this._loading) return;
    let renderer = null;
    try { renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true, powerPreference:"low-power" }) } catch(e){}
    if (!renderer) return this._fallback();
    renderer.setPixelRatio(Math.min(devicePixelRatio||1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
    this._r = renderer; this.shadowRoot.append(renderer.domElement);
    renderer.domElement.addEventListener("webglcontextlost", e => { e.preventDefault();
      setTimeout(() => { if (this._r !== renderer) return; this._release(); this._lost = (this._lost || 0) + 1;
        if (this._lost > 3) return this._fallback();                              // keeps failing: her picture instead
        if (this._visible && this.isConnected) this._gl() }, 250) }, { once: true });
    if (!this._scene){
      this._loading = true;
      let gltf; try { gltf = await loadModel() } catch(e){ this._loading = false; this._release(); return this._fallback() }
      this._loading = false;
      if (!this._r) return;                                   // scrolled away while loading
      const scene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3f22, 1.1); scene.add(hemi);
      const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-3,5,4.5); scene.add(key);
      this._lights = { hemi, key, h: hemi.intensity, k: key.intensity, kc: key.color.clone() };
      const rim = new THREE.DirectionalLight(0xffffff, 1.6); rim.position.set(3,3,-4); scene.add(rim);
      this._cam = new THREE.PerspectiveCamera(FOV, 1, .1, 50);
      // per-instance copy of the model (meshes are shared, nodes are not)
      const model = cloneSkinned(gltf.scene);          // own skeleton per Amy (the body and tail bend)
      this._wrap = new THREE.Group(); this._wrap.add(model); scene.add(this._wrap);
      this._wrap.rotation.order = "YXZ";                // a lean is relative to where she faces
      this._armL = model.getObjectByName("armL"); this._armR = model.getObjectByName("armR");
      this._armRest = [this._armL?.quaternion.clone(), this._armR?.quaternion.clone()];   // arms at rest (pose "spin" reaches out from here)
      this._eyesH = model.getObjectByName("eyes_happy"); this._eyesR = model.getObjectByName("eyes_round");
      // soft contact shadow
      const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), gr = g.createRadialGradient(64,64,0,64,64,64);
      gr.addColorStop(0,"rgba(0,0,0,.38)"); gr.addColorStop(.6,"rgba(0,0,0,.12)"); gr.addColorStop(1,"rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0,0,128,128);
      this._shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8,1.8), new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(c), transparent:true, depthWrite:false }));
      this._shadow.rotation.x = -Math.PI/2; this._shadow.position.y = .005; scene.add(this._shadow);
      this._mixer = new THREE.AnimationMixer(model);
      this._actions = Object.fromEntries(gltf.animations.map(a => [a.name, this._mixer.clipAction(a)]));
      this._keyed = Object.fromEntries(gltf.animations.map(a => [a.name, new Set(a.tracks.filter(k => k.name.endsWith(".quaternion")).map(k => k.name.split(".")[0]))]));
      this._bones = {}; this._boneRest = {};
      model.traverse(o => { if (o.isBone){ this._bones[o.name] = o; this._boneRest[o.name] = o.quaternion.clone() } });
      this._scene = scene; this._model = model;
      this._dress(model);
      this._play(false);
      try {                                                 // activities never stall on new shaders: compile them now, off the main thread where possible
        const g = warmUp(); scene.add(g);
        Promise.resolve(renderer.compileAsync ? renderer.compileAsync(scene, this._cam) : renderer.compile(scene, this._cam)).catch(() => {}).finally(() => scene.remove(g));
      } catch (e) {}
      prebuild();                                           // once per page: build every prop ahead of time
      // the T-rex (rex.js): fetched and built in quiet moments, so the taps that lead up to it never stutter
      const idle = window.requestIdleCallback ? f => requestIdleCallback(f, { timeout:8000 }) : f => setTimeout(f, 6000);
      idle(() => loadRex().then(() => idle(() => { const b = this.closest("button"); if (!b || b.dataset.react) this._prepRex() })).catch(() => {}));
    }
    // environment reflections for the glossy visor (per graphics context)
    const pm = new THREE.PMREMGenerator(renderer); this._scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose();
    this._resize(); this._loop();
  }
  /* ---------- cute extras, own colour, hats ---------- */
  _dress(model){
    model.updateMatrixWorld(true);                       // still in the rest pose here
    const head = model.getObjectByName("head"); this._head = head;
    this._headInv = head.matrixWorld.clone().invert();
    const toHead = o => { o.applyMatrix4(this._headInv); head.add(o); return o };
    // own copy of the plush material so each Amy can have her own colour
    const body = model.getObjectByName("AmyBody");
    this._plush = body.material.clone();
    model.traverse(o => { if (o.isMesh && o.material.name === "AmyPlush") o.material = this._plush });
    this._bodyBox = new THREE.Box3().setFromObject(body, true);
    // blush cheeks: soft pink spots found on her body just under the visor
    const tex = blushTex(), ray = new THREE.Raycaster();
    const eb = new THREE.Box3().setFromObject(this._eyesH, true), ec = eb.getCenter(new THREE.Vector3()), ew = (eb.max.x-eb.min.x)/2;
    const vb = new THREE.Box3().setFromObject(model.getObjectByName("AmyVisor"), true), vc = vb.getCenter(new THREE.Vector3()), vw = (vb.max.x-vb.min.x)/2;
    this._visor = vb.clone(); this._headRest = head.quaternion.clone();   // for activities (acts.js): mouth, head turns
    for (const sx of [-1, 1]){
      const x = vc.x + sx*vw*.62, y = vb.min.y - .07;
      ray.set(new THREE.Vector3(x, y, 4), new THREE.Vector3(0,0,-1));
      const hit = ray.intersectObject(body, false)[0]; if (!hit) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(.42,.26), new THREE.MeshBasicMaterial({ map:tex, transparent:true, depthWrite:false, opacity:.85 }));
      const nrm = hit.face ? hit.face.normal.clone().transformDirection(body.matrixWorld) : new THREE.Vector3(0,0,1);
      m.position.copy(hit.point).addScaledVector(nrm, .012); m.lookAt(m.position.clone().add(nrm)); m.renderOrder = 2;
      toHead(m); (this._cheeks ||= []).push(m); m.userData.s = m.scale.clone();
    }
    // heart eyes for when she's excited
    this._hearts = new THREE.Group(); const hg = heartGeo(), hm = new THREE.MeshBasicMaterial({ color:0xFF4F9A, depthTest:false, transparent:true });
    for (const sx of [-1, 1]){ const h = new THREE.Mesh(hg, hm); h.renderOrder = 5; h.position.set(ec.x + sx*ew*.55, ec.y, eb.max.z + .03); h.userData.s = (eb.max.y-eb.min.y)*2.4; h.scale.setScalar(h.userData.s); this._hearts.add(h) }
    this._hearts.visible = false; toHead(this._hearts);
    // slightly bigger eyes
    for (const e of [this._eyesH, this._eyesR]) if (e){ e.scale.x = e.scale.z = 1.14 }
    this._applyLook();
  }
  _applyLook(){
    if (!this._plush) return;
    const col = this.getAttribute("color") || LIME;
    this._plush.color.set(col);
    if (this._plush.sheenColor) this._plush.sheenColor.set(col).lerp(new THREE.Color(1,1,1), .35);
    const hat = this.getAttribute("hat") || "none";
    if (hat === this._hatName) return; this._hatName = hat;
    if (this._hat){ this._hat.removeFromParent(); this._hat.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.() }); this._hat = null }
    if (hat === "none") return;
    const g = makeHat(hat, this._bodyBox); if (!g) return;
    g.applyMatrix4(this._headInv); this._head.add(g); this._hat = g; this._hatBase = g.scale.clone();
    this._hatPop = performance.now()/1000;
  }
  /* where a body part is on the page right now, e.g. el.point("tail1") = her bum */
  point(name){
    const o = this._model?.getObjectByName(name), r = this.getBoundingClientRect();
    if (!o || !this._cam || !this._r) return { x:r.left + r.width/2, y:r.top + r.height*.7 };
    const c = this._r.domElement.getBoundingClientRect();   // the drawing is bigger than her box (PAD)
    this._wrap.updateMatrixWorld(true);
    const v = (o.isMesh ? new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()) : o.getWorldPosition(new THREE.Vector3())).project(this._cam);   // meshes: their middle
    return { x:c.left + (v.x+1)/2*c.width, y:c.top + (1-v.y)/2*c.height };
  }
  _release(){
    cancelAnimationFrame(this._raf); this._raf = 0;
    if (this._r){ this._scene?.environment?.dispose(); if (this._scene) this._scene.environment = null; this._r.dispose(); this._r.forceContextLoss(); this._r.domElement.remove(); this._r = null }
  }
  _play(fade){
    const [name, speed, loop] = CLIP[this._pose] || (this._pose.startsWith("skit_") ? [this._pose,1,this._pose.includes("dance")]
      : this._pose.startsWith("do_") ? (ACTS[this._pose.slice(3)]?.clip || CLIP.idle) : CLIP.idle), next = this._actions[name];
    if (!next) return;
    next.reset(); next.setEffectiveTimeScale(speed); next.setEffectiveWeight(1);
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = !loop;
    if (this._pose === "walkin") this._walkDone = false;
    this._flourish = 0; this._nextFlourish = undefined;
    if (fade && this._cur && this._cur !== next){ next.play(); this._cur.crossFadeTo(next, RM.matches ? 0 : FADE, false) } else { Object.values(this._actions).forEach(a=>a.stop()); next.play() }
    this._cur = next; this._curName = name;
  }
  _resize(){
    if (!this._r || !this._cam) return;
    const w = this.clientWidth||1, h = this.clientHeight||1, cam = this._cam, aspect = w/h, vf = THREE.MathUtils.degToRad(FOV)/2;
    this._r.setSize(w*(1+PAD.l+PAD.r), h*(1+PAD.t+PAD.b), false); cam.aspect = aspect;
    const d = Math.max(4.3/(2*Math.tan(vf)), 3.6/(2*Math.tan(vf)*aspect));   // whole body, tail and a jump in frame
    cam.setViewOffset(w, h, -PAD.l*w, -PAD.t*h, w*(1+PAD.l+PAD.r), h*(1+PAD.t+PAD.b));   // same size, plus room around her (see PAD)
    const L = this._lift || 0; cam.position.set(.35, 1.95 - L, d); cam.lookAt(.35, 1.82 - L, 0); cam.updateProjectionMatrix();
    this._draw(performance.now()/1000, 0);
  }
  _loop(){
    if (this._raf || !this._r || !this._scene) return;
    let last = performance.now()/1000;
    const tick = () => {
      if (!this._visible || document.hidden || !this._r){ this._raf = 0; return }
      const now = performance.now()/1000, dt = Math.min(.05, now-last); last = now;
      this._draw(now, dt); this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  /* Two Amys link arms and hop round in a circle (a square-dance swing), then land side by side and cheer.
     They stand shoulder to shoulder facing opposite ways, inside (right) arms hooked, free arm up in the air.
     The app stacks both in one box so they share a centre; spinPhase 0 starts on the left, 1 on the right;
     spinStart is one clock for both, so they hop and turn together. */
  _spinStep(t){
    const { T, N, R, CX } = SPIN;
    const start = this.spinStart ?? (this.spinStart = t + .4), left = !this.spinPhase;
    const k = Math.min(1, Math.max(0, (t - start) / T)), e = k < .5 ? 4*k*k*k : 1 - Math.pow(2 - 2*k, 3)/2;   // speed up, then slow to a stop
    const phi = (left ? Math.PI : 0) + 2*Math.PI*N*e;              // where she is on the circle
    const x = CX + R*Math.cos(phi), z = R*Math.sin(phi);
    const lift = (R - z) * .22;                                     // seen a little from above: the one at the back sits higher, so she's never hidden
    const hp = t > start && k < 1 ? Math.abs(Math.sin((t - start) * Math.PI / .36)) : 0;          // hop, hop, hop
    const end = t - start - T, front = left ? .35 : -.35;
    let face = -phi;                                                // facing the way she moves, right side to the middle
    this._spinFrom ??= this._yaw ?? face;                           // where she faced when the swing began: turn into it smoothly
    const w = Math.min(1, Math.max(0, (t - start + .5) / .5));
    face += Math.atan2(Math.sin(this._spinFrom - face), Math.cos(this._spinFrom - face)) * (1 - w*w*(3 - 2*w));
    face = front + Math.atan2(Math.sin(face - front), Math.cos(face - front));                     // nearest way round to the camera
    const u = end > 0 ? Math.min(1, end / .5) : 0, yaw = face + (front - face) * u*u*(3 - 2*u);   // after landing, turn to the camera
    const hold = Math.min(1, Math.max(0, (t - start + .45) / .4)) * (end > 0 ? Math.max(0, 1 - end / .35) : 1);
    this._wx = x; this._yaw = yaw;
    this._wrap.position.set(x, hp * .4 + lift * (1 - u), z * (1 - u));
    this._wrap.rotation.set(0, yaw, -.13 * hold);                   // lean out a little against the pull
    this._wrap.scale.set(1, 1, 1);
    this._shadow.position.set(x, .005 + lift * (1 - u), z * (1 - u)); this._shadow.material.opacity = 1 - hp * .5;
    (this.spinLayer || this).style.zIndex = z * (1 - u) > .02 ? 3 : 2;   // whoever is in front is drawn on top (spinLayer: her container, if it has its own layer)
    if (hold > 0 && this._armRest[0]) [[this._armR, this._armRest[1], ARM_LINK], [this._armL, this._armRest[0], [ARM_FREE[0], ARM_FREE[1] + .3*Math.sin(t*11)]]].forEach(([bone, rest, a]) => {
      _qa.copy(rest).multiply(_qb.setFromEuler(_eu.set(a[0], 0, a[1]))); bone.quaternion.slerp(_qa, hold) });
    if (end > .6) { this.offsetX = this.spinSpread ? CX + (left ? -1 : 1) * this.spinSpread : x; this.turn = front + .35; this.spinStart = null; this._spinFrom = undefined; this.setAttribute("pose", this.spinEnd || "cheer") }
  }
  /* An activity for the night she's going to (acts.js): props are built once, then she and they move every frame.
     actStart: a shared clock, so a group plays together. actMirror: the Amy on the right of a pair (props go outside).
     actIndex: her place in the group (the first one talks first, holds the selfie phone). */
  _doAct(t, dt = 0){
    const name = this._pose.slice(3), A = ACTS[name]; if (!A || !this._visor) return;
    if (!this._act || this._act.name !== name){
      this._endAct(true);                                  // from one activity to the next: keep her arms where they are
      const root = new THREE.Group(); this._scene.add(root);
      root.position.set(this._wrap.position.x, 0, this._wrap.position.z); root.rotation.set(0, this._wrap.rotation.y, 0); root.updateMatrixWorld();
      this._act = { name, root, t0: this.actStart ?? t, st: null };
      const st = {}; this._act.st = Object.assign(st, A.build(root, this, st) || {});
    }
    const k = this._act, time = Math.max(0, t - k.t0);
    k.root.position.set(this._wrap.position.x, 0, this._wrap.position.z); k.root.rotation.set(0, this._wrap.rotation.y, 0); k.root.updateMatrixWorld();
    prepare(this, k.st, time, dt);
    A.step(this, k.st, time, k.root);
  }
  /* bones the clips running right now are moving (the rest are put back to rest before an activity acts on them) */
  _liveKeyed(){
    const s = new Set(); for (const a of Object.values(this._actions)) if (a.isRunning() && a.getEffectiveWeight() > 0) this._keyed[a.getClip().name]?.forEach(n => s.add(n));
    return s;
  }
  _endAct(switching){
    const k = this._act; if (!k) return; this._act = null; this._hush();
    k.st?._attached?.forEach(o => o.parent?.remove(o));   // instruments she held
    if (!switching){ this._actArm = null; this.eyes = "" }
    this._scene.remove(k.root);
    release(k.root, k.st);                                // frees only what this activity made for itself
    if (switching) return;
    if (this._armRest){ this._armL?.quaternion.copy(this._armRest[0]); this._armR?.quaternion.copy(this._armRest[1]) }
    for (const n in this._boneRest) if (!["armL","armR"].includes(n) && !this._liveKeyed().has(n)) this._bones[n].quaternion.copy(this._boneRest[n]);
  }
  _draw(t, dt){
    if (!this._scene) return;
    const still = RM.matches, pt = t - this._t0;
    this._mixer.update(still ? 0 : dt/(window.SLOWMO||1));   // SLOWMO: testing only
    // out of taps: little lines timed to the "sad" skit (peeks into her hands, shakes them, melts)
    if (this._curName === "sad" && this.getAttribute("lines") === "out" && !this.mood && !this._taps && !still) {
      const ct = this._cur.time % this._cur.getClip().duration;
      if (this._sadPrev != null) for (const [at, text] of SAD_BEATS) if (this._sadPrev < at && ct >= at) this._say(text, "meh");
      this._sadPrev = ct;
    } else this._sadPrev = null;
    // walk in from the right, turn to the camera, then sit and wave
    const skit = this._pose.startsWith("skit_");
    let x = this.offsetX || 0, yaw = (skit ? 0 : -.35) + (this.turn || 0);
    if (this._pose === "walkin" && !still){
      if (pt < 2.2){ x = 3.6*(1 - pt/2.2); yaw = -1.3 }
      else if (!this._walkDone){ this._walkDone = true; const w = this._actions.wave; w.reset().play(); this._cur.crossFadeTo(w, .5, false); this._cur = w }
    }
    this._wx = this._wx==null ? x : this._wx + (x - this._wx)*(dt ? 1-Math.exp(-dt*14) : 1);
    this._yaw = this._yaw==null ? yaw : this._yaw + (yaw - this._yaw)*(dt ? 1-Math.exp(-dt*6) : 1);
    this._lookS += (this._look - this._lookS)*(dt ? 1-Math.exp(-dt*5) : 1);
    // tap: a springy hop with a jelly wobble that overshoots and settles (damped spring)
    const hp = t - this._hop, hop = !still && hp < .42 ? Math.sin(hp/.42*Math.PI) : 0;
    const jelly = !still && hp < 1.2 ? Math.exp(-4.2*hp)*Math.sin(hp*22) : 0;
    // excited: little happy bounces on repeat
    const ex = this._pose === "excited" && !still, eb = ex ? Math.abs(Math.sin(pt*7.5))*.16 : 0;
    this._wrap.position.set(this._wx, hop*.32 + eb, 0); this._wrap.rotation.x = 0;
    const sh = t - (this._shake ?? -9), shake = !still && sh < .7 ? .22*Math.sin(sh*26)*Math.exp(-4*sh) : 0;   // "no no no"
    this._wrap.rotation.y = this._yaw + (skit ? 0 : this._lookS*.35*(this.mood ? .2 : 1)) + shake;
    const sy = 1 + .09*jelly, sx = 1/Math.sqrt(sy);
    this._wrap.scale.set(sx, sy, sx);
    this._wrap.rotation.z = .05*jelly + (!still && (this._pose==="idle"||this._pose==="calm") ? .035*Math.sin(pt*1.3) : 0) + (ex ? .06*Math.sin(pt*7.5) : 0);
    if (this._hearts){ this._hearts.visible = ex; if (ex){ const k = 1 + .16*Math.sin(pt*9); this._hearts.children.forEach(h => h.scale.setScalar(h.userData.s*k)) } }
    if (this._hat){ const hp2 = t - (this._hatPop||0), k = !still && hp2 < .9 ? 1 + Math.exp(-6*hp2)*Math.sin(hp2*18)*.25 : 1; this._hat.scale.copy(this._hatBase).multiplyScalar(k) }
    this._shadow.position.x = this._wx; this._shadow.material.opacity = 1 - hop*.5;
    if (this._pose === "spin") this._spinStep(still ? t + 99 : t); else this._spinFrom = undefined;
    if (this._pose.startsWith("do_")) this._doAct(still ? 1 : t, still ? 0 : dt); else if (this._act) this._endAct();
    // a little self-started wave now and then while idling, for life
    if (!still && this._pose==="idle" && this._actions.wave){
      this._nextFlourish ??= t + 10 + Math.random()*4;
      if (!this._flourish && t > this._nextFlourish){ this._flourish = t; const w=this._actions.wave; w.reset().setEffectiveWeight(1).play(); this._cur.crossFadeTo(w,.4,false); this._cur=w }
      if (this._flourish && t - this._flourish > 2.4){ this._flourish = 0; this._nextFlourish = t + 10 + Math.random()*4; const i=this._actions.idle; i.reset().play(); this._cur.crossFadeTo(i,.5,false); this._cur=i }
    }
    // eyes: blink now and then; round eyes while thinking
    if (!still && t > this._blinkAt){ this._blink = t; this._blinkAt = t + 2.2 + Math.random()*3.8 }
    const bp = t - this._blink, open = bp < .16 ? Math.abs(Math.cos(bp/.16*Math.PI)) : 1;
    this._eyeMix += ((this._pose==="think" || this._pose==="sad" || this.eyes==="round" || this.mood ? 1 : 0) - this._eyeMix) * (dt ? 1-Math.exp(-dt*12) : 1);
    const lid = { meh: .5, mad: .3, sulk: .25 }[this.mood] || (this._pose === "sad" ? .45 : 1);   // half-closed eyes: unimpressed, or tired
    this._lidS = (this._lidS ?? 1) + (lid - (this._lidS ?? 1)) * (dt ? 1-Math.exp(-dt*10) : 1);
    const bl = this.blush ?? 0;                         // cheeks only show when she blushes
    this._blushS ??= bl;
    this._blushS += (bl - this._blushS)*(dt ? 1-Math.exp(-dt*3) : 1);
    for (const c of this._cheeks || []){ c.material.opacity = Math.min(1, .75*this._blushS); c.visible = this._blushS > .01; c.scale.copy(c.userData.s).multiplyScalar(.8 + .25*this._blushS) }
    const hide = this._hearts?.visible ? 0 : 1;
    if (this._eyesH) this._eyesH.scale.y = Math.max(.01, 1.14*(1-this._eyeMix)*open*hide);
    if (this._eyesR) this._eyesR.scale.y = Math.max(.01, 1.14*this._eyeMix*open*hide*this._lidS);
    let camAt = null, zoomed = false;
    if (this._rex){                                      // T-rex rage (rex.js): it says what to do with Amy, the camera, the lights, the screen and the phone
      const R = this._rexR, o = rexStep(R, still ? 99 : t - this._rex.t0, this._wx), a = o.amy;
      this._model.visible = a.show;
      if (a.show){ this._wrap.scale.multiplyScalar(a.scale); this._wrap.scale.y *= a.sy; this._wrap.position.x += a.jx; this._wrap.position.y += a.jy; this._wrap.rotation.z += a.rz }
      this._plush.emissive?.copy(HOT).multiplyScalar(a.glow);
      const rs = o.rexShown ? o.rexScale || 0 : 0, ss = Math.max(a.show ? a.scale : 0, 1 + .6*rs); this._shadow.scale.set(ss, a.show ? ss : 1 + .3*rs, 1);
      const L = this._lights; L.key.intensity = L.k*(1 + o.light); L.key.color.copy(L.kc).lerp(HOT, o.warm*.45); L.hemi.intensity = L.h*(1 + o.light*.4);
      if (o.flash) this._flash(o.flash);
      if (o.kick) this._kick(o.kick);
      if (o.say) this._say(o.say[0], o.say[1]);
      if (o.back) this._rexBack(t);
      if (o.buzz && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(o.buzz);
      if (o.shake){ camAt = this._cam.position.clone(); this._cam.position.x += o.shake*(Math.sin(t*61)*.6 + Math.sin(t*97)*.4); this._cam.position.y += o.shake*(Math.sin(t*67 + 1)*.6 + Math.sin(t*89 + 2)*.4) }
      if (o.zoom > .002){ this._cam.zoom = 1 + o.zoom; this._cam.updateProjectionMatrix(); zoomed = true }
      if (o.done || still) this._endRex(t);
    }
    this._r?.render(this._scene, this._cam);
    if (camAt) this._cam.position.copy(camAt);
    if (zoomed){ this._cam.zoom = 1; this._cam.updateProjectionMatrix() }
    if (this._act?.st) finish(this, this._act.st);       // activity acting is per frame: bones back as the clip left them
  }
}
/* ---------- what she says when you keep tapping her ---------- */
const SAD_BEATS = [[2.2, "Any taps in here?"], [3.9, "Nope. Empty."], [6.0, "😮‍💨"]];
const LINES = {
  normal: { hey: ["Hey!", "Hi there 👋", "Hehe, hi!"], meh: ["Yes?", "Okay, okay…", "I'm right here."],
            mad: ["Stop poking me!", "Seriously?!", "Personal space!"], sulk: ["…", "Not talking to you.", "😤"] },
  out:    { hey: ["Sorry, no taps left 😔", "Come back next month!", "Or upgrade for more ✨"], meh: ["Still none, sorry.", "Poking won't make more.", "Upgrade in Profile 👀"],
            mad: ["They're not in there!", "Stop shaking me!", "Go change your plan!"], sulk: ["…", "Wake me next month.", "😤"] },
};

/* ---------- little builders ---------- */
function blushTex(){
  const c = document.createElement("canvas"); c.width = 128; c.height = 80; const g = c.getContext("2d");
  const gr = g.createRadialGradient(64,40,0,64,40,60); gr.addColorStop(0,"rgba(255,120,160,.95)"); gr.addColorStop(.55,"rgba(255,140,175,.45)"); gr.addColorStop(1,"rgba(255,150,180,0)");
  g.fillStyle = gr; g.fillRect(0,0,128,80); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function heartGeo(){
  const s = new THREE.Shape(); s.moveTo(0,-.42);
  s.bezierCurveTo(-.15,-.27,-.5,-.05,-.5,.18); s.bezierCurveTo(-.5,.42,-.22,.52,0,.3);
  s.bezierCurveTo(.22,.52,.5,.42,.5,.18); s.bezierCurveTo(.5,-.05,.15,-.27,0,-.42);
  return new THREE.ShapeGeometry(s, 16);
}
const mat = (color, o={}) => new THREE.MeshStandardMaterial({ color, roughness:.55, metalness:0, ...o });
function stripes(a, b){
  const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d");
  g.fillStyle = a; g.fillRect(0,0,64,128); g.fillStyle = b; for (let y=-64; y<128; y+=32){ g.beginPath(); g.moveTo(0,y); g.lineTo(64,y+32); g.lineTo(64,y+48); g.lineTo(0,y+16); g.fill() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeHat(type, box){
  const g = new THREE.Group(), top = box.max.y, cx = (box.min.x+box.max.x)/2, cz = (box.min.z+box.max.z)/2 + .05;
  const add = (geo, m, x=0, y=0, z=0) => { const o = new THREE.Mesh(geo, m); o.position.set(x,y,z); g.add(o); return o };
  if (type === "party"){
    add(new THREE.ConeGeometry(.36,.85,40), new THREE.MeshStandardMaterial({ map:stripes("#FF5FA2","#FFD84D"), roughness:.6 }), 0,.42,0);
    add(new THREE.SphereGeometry(.13,20,16), mat("#8B6CFF"), 0,.88,0);
    g.position.set(cx+.12, top-.16, cz); g.rotation.z = -.22;
  } else if (type === "crown"){
    const gold = mat("#FFC531", { metalness:.85, roughness:.28 });
    add(new THREE.CylinderGeometry(.42,.4,.24,40,1,true), gold, 0,.12,0).material.side = THREE.DoubleSide;
    for (let i=0;i<6;i++){ const a = i/6*Math.PI*2; add(new THREE.ConeGeometry(.08,.22,12), gold, Math.sin(a)*.41,.34,Math.cos(a)*.41) }
    for (let i=0;i<3;i++){ const a = (i-1)*.55; add(new THREE.SphereGeometry(.055,14,10), mat(["#FF5FA2","#59C8FF","#FF5FA2"][i], { roughness:.15 }), Math.sin(a)*.43,.12,Math.cos(a)*.43) }
    g.position.set(cx, top-.2, cz); g.rotation.z = -.12;
  } else if (type === "beanie"){
    const knit = mat("#FF6B8B", { roughness:.95 });
    add(new THREE.SphereGeometry(.6,40,20,0,Math.PI*2,0,Math.PI/2), knit, 0,0,0).scale.set(1,.75,1);
    add(new THREE.TorusGeometry(.58,.1,14,48), mat("#FFFFFF", { roughness:.95 }), 0,.02,0).rotation.x = Math.PI/2;
    add(new THREE.SphereGeometry(.16,20,16), mat("#FFFFFF", { roughness:1 }), 0,.5,0);
    g.position.set(cx, top-.2, cz); g.rotation.z = -.1; g.scale.setScalar(1.12);
  } else if (type === "flower"){
    const pet = mat("#FF8FC1", { roughness:.6 });
    for (let i=0;i<6;i++){ const a = i/6*Math.PI*2, p = add(new THREE.SphereGeometry(.13,18,12), pet, Math.cos(a)*.17, Math.sin(a)*.17, 0); p.scale.set(1,1,.45) }
    add(new THREE.SphereGeometry(.1,18,12), mat("#FFD84D"), 0,0,.04).scale.set(1,1,.6);
    g.position.set(cx+.42, top-.3, cz+.42); g.rotation.set(-.35,.3,-.3); g.scale.setScalar(1.7);
  } else if (type === "bow"){
    const pink = mat("#FF4F9A", { roughness:.45 });
    for (const s of [-1,1]){ const c = add(new THREE.ConeGeometry(.2,.36,24), pink, s*.2,0,0); c.rotation.z = s*Math.PI/2; c.scale.set(1,1,.55) }
    add(new THREE.SphereGeometry(.1,18,12), pink, 0,0,0);
    g.position.set(cx+.42, top-.22, cz+.12); g.rotation.set(0,.2,-.45);
  } else if (type === "halo"){
    add(new THREE.TorusGeometry(.38,.055,16,56), new THREE.MeshStandardMaterial({ color:"#FFE680", emissive:"#FFD84D", emissiveIntensity:.9, roughness:.3 }), 0,0,0).rotation.x = Math.PI/2;
    g.position.set(cx, top+.28, cz); g.rotation.z = -.12;
  } else if (type === "sprout"){
    const leaf = mat("#4FC86A", { roughness:.5 });
    add(new THREE.CylinderGeometry(.035,.045,.34,10), mat("#3DA457"), 0,.17,0);
    for (const s of [-1,1]){ const l = add(new THREE.SphereGeometry(.17,20,12), leaf, s*.17,.38,0); l.scale.set(1,.42,.6); l.rotation.z = s*.45 }
    g.position.set(cx, top-.08, cz-.05);
  } else return null;
  g.traverse(o => { if (o.isMesh) o.castShadow = false });
  return g;
}
if (!customElements.get("amy-mascot")) customElements.define("amy-mascot", AmyMascot);
