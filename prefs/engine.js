/* =====================================================================
   Amy preference discovery: ENGINE (model 1.0)
   Pure, reproducible functions. The profile is always recomputed from the
   raw saved answers, so it can be recalculated if the method improves.
   No network or AI calls: the questionnaire never waits on a server.

   Model (transparent, evidence-based):
   - Two-sided trade-offs: Beta(1,1) prior per dimension. A choice adds its
     weight to one side. Score = posterior mean x 100, uncertainty = variance.
     A repeat in the same context counts half, so correlated questions don't
     create false confidence. Contexts are kept separately.
   - Categories (interests, motives, settings...): positive evidence when chosen;
     options shown but not chosen add only a weak relative signal (0.25), never
     a dislike. Negative evidence only from reported dislikes, Best–Worst "least"
     picks (relative, 0.5) or after-the-night ratings.
   - Skips and "can't remember" add nothing. Unknown stays unknown.
   - Adaptive follow-ups: expected reduction in uncertainty x importance for
     Amy's events, divided by expected answer time. Deterministic.
   ===================================================================== */
(function(){
const B = window.AmyBank, MODEL = "1.0";
const QBY = Object.fromEntries(B.QUESTIONS.map(q=>[q.id,q]));
const LIMITS = { maxFollow:4, maxTotal:14, noNewAfter:220, hardStop:235, absolute:240 };
const EST = { binary:8, single:11, multi:14, bws:16 };
const estSeconds = q => q.type==="single" ? (q.options.length>4 ? 13 : 11) : EST[q.type];
const THRESH = 0.003;         // minimum value (uncertainty reduced per second) worth asking for
const ARM_B_FIXED = [13,21,20,15];

/* ---------- Beta helpers ---------- */
const bvar = (a,b) => a*b/((a+b)**2*(a+b+1));
function binGain(st, w=1){ const {a,b}=st, p=a/(a+b); return bvar(a,b) - (p*bvar(a+w,b) + (1-p)*bvar(a,b+w)) }

/* ---------- Build the evidence state from raw answers ---------- */
function emptyState(){
  const bin = {}; for (const d in B.DIMS) bin[d] = { a:1, b:1, obs:0, ctx:{}, src:{} };
  const cat = {}; for (const k in B.KEYS) cat[k] = { pos:0, neg:0, unchosen:0, src:{} };
  return { bin, cat, neg:{}, negNone:false, answered:0, skipped:0 };
}
function addBin(S, dim, pole, ctx, w, src){
  const d = S.bin[dim]; if (!d) return;
  if (d.ctx[ctx] && (d.ctx[ctx].a + d.ctx[ctx].b) > 0) w *= .5;            // same context again: half weight
  d.a += w*pole; d.b += w*(1-pole); d.obs += w;
  d.ctx[ctx] = d.ctx[ctx] || {a:0,b:0}; d.ctx[ctx].a += w*pole; d.ctx[ctx].b += w*(1-pole);
  d.src[src] = (d.src[src]||0) + w;
}
function addCat(S, key, field, w, src){ const c = S.cat[key]; if (!c) return; c[field] += w; if (field!=="unchosen") c.src[src]=(c.src[src]||0)+w }
function applyEv(S, ev, src, mode){   // mode: "chosen" | "unchosen" | "least"
  for (const [kind, key, a3, a4, a5] of ev){
    if (kind==="bin" && mode==="chosen") addBin(S, key, a3, a4, a5??1, src);
    if (kind==="cat"){ const w = a3??1;
      if (mode==="chosen") addCat(S, key, "pos", w, src);
      else if (mode==="unchosen") addCat(S, key, "unchosen", w, src);
      else if (mode==="least") addCat(S, key, "neg", .5*w, src+":relative") }
    if (kind==="neg" && mode==="chosen") S.neg[key] = { src, soft:true };
  }
}
function buildState(raw){
  const S = emptyState();
  for (const r of (raw.responses||[])){
    const q = QBY[r.qid]; if (!q) continue;
    if (r.skipped){ S.skipped++; continue }
    S.answered++;
    const src = q.src || "hypothetical";
    if (q.type==="bws"){
      const items = r.items.map(id=>q.pool.find(p=>p.id===id));
      for (const it of items){ applyEv(S, it.ev, src, it.id===r.best ? "chosen" : it.id===r.worst ? "least" : "unchosen") }
      continue;
    }
    const chosen = new Set(r.choice);
    const picked = q.options.filter(o=>chosen.has(o.id));
    if (picked.some(o=>o.noEvidence)) continue;                     // "can't remember": nothing learned
    if (q.type==="multi" && picked.some(o=>o.exclusive)){ S.negNone = true; continue }
    for (const o of q.options){
      if (chosen.has(o.id)) applyEv(S, o.ev, src, "chosen");
      else if (q.type==="single" && !o.noEvidence) applyEv(S, o.ev, src, "unchosen");
    }
  }
  for (const l of (raw.learned||[])){                               // after-the-night ratings and check-ins
    if (S.cat[l.key]) addCat(S, l.key, l.dir>0 ? "pos" : "neg", l.w, l.src||"experience");
  }
  return S;
}

/* ---------- Turn evidence into a profile ---------- */
const conf = obs => obs<=0 ? "insufficient" : obs<1.25 ? "preliminary" : obs<2.5 ? "moderate" : "supported";
function binRecord(dim, d){
  const mean = d.a/(d.a+d.b), sides = B.DIMS[dim].sides;
  let label;
  if (d.obs<=0) label = "insufficient information";
  else if (mean>=.75 && d.obs>=2) label = "strong lean: "+sides[0];
  else if (mean>=.6) label = "moderate lean: "+sides[0];
  else if (mean<=.25 && d.obs>=2) label = "strong lean: "+sides[1];
  else if (mean<=.4) label = "moderate lean: "+sides[1];
  else label = "neutral or mixed";
  const contexts = {};
  for (const c in d.ctx){ const x=d.ctx[c], n=x.a+x.b; if (n>0) contexts[c] = x.a/n>=.6 ? sides[0] : x.a/n<=.4 ? sides[1] : "mixed" }
  return { id:dim, category:"behaviour", type:"trade-off", sides, score: d.obs>0 ? Math.round(mean*100) : null,
    uncertainty:+bvar(d.a,d.b).toFixed(4), label, confidence:conf(d.obs), positive:+(d.a-1).toFixed(2), negative:+(d.b-1).toFixed(2),
    observations:+d.obs.toFixed(2), contexts, sources:Object.keys(d.src), model_version:MODEL };
}
function catRecord(key, c){
  const e = c.pos + c.neg + .25*c.unchosen, est = (c.pos+1)/(c.pos+c.neg+.25*c.unchosen+2);
  let label;
  if (e<=0) label = "insufficient information";
  else if (est>=.72 && c.pos>=1.5) label = "strong positive";
  else if (est>=.58 && c.pos>0) label = "moderate positive";
  else if (est<=.28 && c.neg>=1) label = "strong dislike";
  else if (est<.42 && c.neg>0) label = "moderate dislike";
  else label = "neutral or mixed";                                   // low but no dislike evidence is NOT a dislike
  const group = {i:"lifestyle",m:"motivation",g:"social setting",a:"aesthetic",env:"environment",cul:"culture",food:"food"}[key.split(":")[0]];
  return { id:key, name:B.KEYS[key][0], category:group, score: e>0 ? Math.round(est*100) : null, label, confidence:conf(c.pos+c.neg+.25*c.unchosen),
    positive:+c.pos.toFixed(2), negative:+c.neg.toFixed(2), not_chosen:+c.unchosen.toFixed(2), observations:+(c.pos+c.neg).toFixed(2),
    sources:Object.keys(c.src), model_version:MODEL };
}
const EDIT_SCORE = { love:[90,"strong positive"], like:[70,"moderate positive"], neutral:[50,"neutral or mixed"], dislike:[25,"moderate dislike"], exclude:[0,"explicit exclusion"] };

function computeProfile(raw){
  const S = buildState(raw), prefs = {}, now = new Date().toISOString();
  for (const d in S.bin) prefs[d] = { ...binRecord(d, S.bin[d]), updated:now };
  for (const k in S.cat) prefs[k] = { ...catRecord(k, S.cat[k]), updated:now };
  const edits = raw.edits || {}, exclusions = [];
  for (const k in edits){                                            // your own corrections always win
    const v = edits[k];
    if (k.startsWith("neg:")) continue;
    if (B.DIMS[k] && typeof v==="number"){ const p=prefs[k]; p.score=Math.round(v*100); p.label = v>.55 ? "set by you: "+p.sides[0] : v<.45 ? "set by you: "+p.sides[1] : "set by you: no preference"; p.confidence="set by you"; p.sources=[...p.sources,"explicit"] }
    else if (prefs[k] && EDIT_SCORE[v]){ const [s,l]=EDIT_SCORE[v]; Object.assign(prefs[k],{score:s,label:l,confidence:"set by you",sources:[...prefs[k].sources,"explicit"]}); if (v==="exclude") exclusions.push(k) }
  }
  const negative = Object.keys(S.neg).filter(k=>edits["neg:"+k]!=="off");
  for (const k in edits){ if (k.startsWith("neg:")){ const n=k.slice(4); if (edits[k]==="soft" && !negative.includes(n)) negative.push(n); if (edits[k]==="exclude"){ if(!negative.includes(n)) negative.push(n); exclusions.push("neg:"+n) } } }
  if (edits.alcohol==="exclude") exclusions.push("alcohol");
  const sess = raw.session || {};
  const answered = (raw.responses||[]).filter(r=>!r.skipped).length;
  return {
    questionnaire_version:B.VERSION, model_version:MODEL,
    completion_time_seconds: sess.elapsed!=null ? Math.round(sess.elapsed) : null,
    questions_answered: answered, questions_skipped: S.skipped,
    profile_status: sess.status==="complete" && answered>=10 ? "complete" : "preliminary",
    preferences: prefs, negative_preferences: negative, no_reported_dealbreakers: S.negNone && !negative.length,
    explicit_exclusions: exclusions,
    unmeasured_preferences: Object.values(prefs).filter(p=>p.score==null).map(p=>p.id),
    updated: now,
  };
}

/* ---------- Adaptive question selection ---------- */
function questionValue(q, S, already){
  let total = 0; const seen = new Set();
  const opts = q.type==="bws" ? bwsItems(S).map(id=>q.pool.find(p=>p.id===id)) : q.options.filter(o=>!o.noEvidence && !o.exclusive);
  const n = Math.max(2, opts.length);
  for (const o of opts) for (const [kind,key,a3,a4,a5] of o.ev){
    if (kind==="bin"){ if (seen.has(key)) continue; seen.add(key);
      let w = a5??1; const d = S.bin[key]; if (d.ctx[a4] && d.ctx[a4].a+d.ctx[a4].b>0) w*=.5;
      total += B.DIMS[key].importance * binGain(d, w) * (already.has(key) ? .4 : 1) }
    if (kind==="cat"){ const c = S.cat[key], e = c.pos+c.neg+.25*c.unchosen, w = a3??1;
      total += B.KEYS[key][1] * .028 * w * (2/n) / (1+e) * (already.has(key) ? .4 : 1) }
  }
  return total / estSeconds(q);
}
function measures(q){ const s=new Set(); (q.options||q.pool).forEach(o=>o.ev.forEach(e=>{ if(e[0]!=="neg") s.add(e[1]) })); return s }
// Best–Worst: show the 4 experiences we know least about (stable order).
function bwsItems(S){
  const pool = QBY[29].pool;
  const unc = it => { let e=0; it.ev.forEach(([k,key])=>{ if(k==="cat"){ const c=S.cat[key]; e+=c.pos+c.neg+.25*c.unchosen } }); return e };
  return pool.map((it,i)=>({id:it.id,e:unc(it),i})).sort((a,b)=>a.e-b.e||a.i-b.i).slice(0,4).map(x=>x.id);
}
/* Decide what to ask next. Returns {qid, items?, why} or {done:true, why}. */
function nextQuestion(raw, elapsed){
  const res = raw.responses||[], asked = new Set(res.map(r=>r.qid));
  if (res.length >= LIMITS.maxTotal) return { done:true, why:"question limit" };
  if (elapsed >= LIMITS.noNewAfter) return { done:true, why:"time budget" };
  for (const id of B.CORE_IDS) if (!asked.has(id)){
    if (elapsed + estSeconds(QBY[id]) > LIMITS.hardStop) return { done:true, why:"time budget" };
    return { qid:id, why:"core" };
  }
  const follow = res.filter(r=>!QBY[r.qid].core);
  if (follow.length >= LIMITS.maxFollow) return { done:true, why:"follow-up limit" };
  if (res.filter(r=>r.skipped).length > res.length/2) return { done:true, why:"mostly skipped: don't push" };
  const S = buildState(raw);
  if ((raw.arm||"C")==="B"){                                          // experiment arm B: fixed follow-ups
    const id = ARM_B_FIXED.find(i=>!asked.has(i));
    return id && elapsed+estSeconds(QBY[id])<=LIMITS.hardStop ? { qid:id, items: id===29?bwsItems(S):undefined, why:"fixed (arm B)" } : { done:true, why:"fixed set done" };
  }
  const already = new Set(); follow.forEach(r=>measures(QBY[r.qid]).forEach(k=>already.add(k)));
  let best = null;
  for (const q of B.QUESTIONS){
    if (q.core || asked.has(q.id)) continue;
    if (elapsed + estSeconds(q) > LIMITS.hardStop) continue;
    const v = questionValue(q, S, already);
    if (!best || v > best.v + 1e-12) best = { q, v };
  }
  if (!best || best.v < THRESH) return { done:true, why:"enough information" };
  return { qid:best.q.id, items: best.q.id===29 ? bwsItems(S) : undefined, why:"highest information per second", value:+best.v.toFixed(5) };
}

/* ---------- What the profile means for Amy's events ---------- */
function matchVector(P){
  if (!P) return null;
  const p = P.preferences, val = k => p[k] && p[k].score!=null ? +(p[k].score/100).toFixed(2) : null;
  const i = {}; ["food","arts","music","nature","sports","learning","wellness","social","creative"].forEach(k=>i[k]=val("i:"+k));
  return { v:3, i, live:val("cul:live_music"), stage:val("cul:stage"), art:val("cul:art"),
    lively:val("lively"), social:val("social_energy"), active:val("active"), risk:val("risk"), spont:val("spontaneity"), premium:val("premium"),
    small: Math.max(val("g:small")??0, val("g:pair")??0) || null, large: val("g:large"),
    s: Object.fromEntries(Object.keys(p).map(k=>[k,val(k)]).filter(([,x])=>x!=null)),   // every answer, for match.js
    neg:P.negative_preferences, excl:P.explicit_exclusions };
}

/* ---------- Plain-language summary (only what the evidence supports) ---------- */
const PHRASE = {
  "i:food":"food and culinary discoveries","i:arts":"arts and culture","i:music":"live music and entertainment","i:nature":"time outdoors","i:sports":"being active",
  "i:learning":"learning something new","i:wellness":"calm, restorative time","i:social":"meeting and spending time with people","i:creative":"creative activities","i:shopping":"design and shopping",
  "m:curiosity":"discovery","m:adventure":"adventure","m:connection":"shared experiences","m:comfort":"comfort","m:variety":"variety","m:growth":"personal growth","m:enjoyment":"simple enjoyment",
  "cul:live_music":"live music","cul:stage":"theatre and film","cul:art":"contemporary art","cul:history":"history","food:street":"street food","food:fine":"creative fine dining","food:international":"unfamiliar cuisines","food:traditional":"comfort food",
};
const DUPE = { "m:connection":"i:social", "m:curiosity":"i:learning", "m:comfort":"i:wellness", "cul:live_music":"i:music", "cul:art":"i:arts" };   // near-identical labels: show one
const DUPE_REV = Object.fromEntries(Object.entries(DUPE).map(([k,v])=>[v,k]));
function summarize(P){
  const p = P.preferences, strength = r => r.score==null ? 0 : Math.abs(r.score-50) * Math.min(r.observations||1, 3) * (r.confidence==="set by you" ? 3 : 1);
  const pos = Object.values(p).filter(r=>!r.type && /positive/.test(r.label)).sort((a,b)=>strength(b)-strength(a)||a.id.localeCompare(b.id));
  const leans = Object.values(p).filter(r=>r.type && /lean|set by you: (?!no)/.test(r.label)).sort((a,b)=>strength(b)-strength(a)||a.id.localeCompare(b.id));
  const top = [...pos.map(r=>({id:r.id,text:r.name,s:strength(r)})), ...leans.map(r=>({id:r.id,text:(r.score>=50?r.sides[0]:r.sides[1]).replace(/^./,c=>c.toUpperCase()),s:strength(r)}))]
               .sort((a,b)=>b.s-a.s)
               .filter((x,i,arr)=>!(DUPE[x.id] && arr.slice(0,i).some(y=>y.id===DUPE[x.id])) && !(DUPE_REV[x.id] && arr.slice(0,i).some(y=>y.id===DUPE_REV[x.id])))
               .slice(0,5);
  const dislikes = [...P.negative_preferences.map(k=>B.NEG[k]), ...Object.values(p).filter(r=>/dislike|exclusion/.test(r.label)).map(r=>r.name||r.id)].slice(0,3);
  const s = [];
  const ints = pos.filter(r=>PHRASE[r.id]).slice(0,3).map(r=>PHRASE[r.id]);
  if (ints.length) s.push(`You seem drawn to ${ints.length>1 ? ints.slice(0,-1).join(", ")+" and "+ints.at(-1) : ints[0]}.`);
  const lean = id => p[id] && p[id].observations>0 && p[id].score!=null ? p[id].score : null;
  if (lean("premium")>=60 && lean("discovery")>=60) s.push("You seem to choose quality over convenience when something is genuinely memorable.");
  else if (lean("authenticity")>=60) s.push("Local, lesser-known places may appeal to you more than famous ones.");
  else if (lean("novelty")>=60) s.push("You often seem to choose something new over a familiar favourite.");
  else if (lean("novelty")!=null && lean("novelty")<=40) s.push("A trusted favourite often seems to win over something untested.");
  const quiet = (lean("lively")!=null && lean("lively")<=40) || ((p["g:small"].score||0)>=60 || (p["g:pair"].score||0)>=60);
  if (P.negative_preferences.includes("crowds") || quiet) s.push("Smaller, calmer settings may suit you better than crowded events.");
  else if (lean("lively")>=60 || (p["g:large"].score||0)>=60) s.push("Lively places with lots of people seem to energise you.");
  for (const id of ["spontaneity","novelty","authenticity","premium","active"]){        // context matters: say so
    const c = p[id]?.contexts || {}, vals = Object.entries(c).filter(([,v])=>v!=="mixed");
    const a = vals.find(([,v])=>v===p[id].sides[0]), b = vals.find(([,v])=>v===p[id].sides[1]);
    if (a && b){ s.push(`It may depend on the situation: ${p[id].sides[0]} for ${a[0]}, but ${p[id].sides[1]} for ${b[0]}.`); break }
  }
  if (!s.length) s.push("There isn't enough to go on yet. Amy will learn from the nights you choose and rate.");
  const early = P.profile_status!=="complete" || P.questions_answered<8;
  return { top, dislikes, text:(early ? "An early read from a few answers: " : "") + s.join(" "), early };
}

/* ---------- Analytics (stored on this device) ---------- */
const AKEY = "amy_analytics";
function log(type, data={}){
  try { const a = JSON.parse(localStorage.getItem(AKEY)||"[]"); a.push({ t:Date.now(), type, ...data }); localStorage.setItem(AKEY, JSON.stringify(a.slice(-3000))) } catch(e){}
}
function analytics(){
  let a=[]; try{ a = JSON.parse(localStorage.getItem(AKEY)||"[]") }catch(e){}
  const sess = {};
  for (const e of a){ if (!e.sid) continue; const s = sess[e.sid] ||= { arm:e.arm, shown:[], answered:0, skipped:0, done:null, last:null };
    if (e.type==="q_shown"){ s.shown.push(e.qid); s.last=e.qid } if (e.type==="q_answer") e.skipped ? s.skipped++ : s.answered++; if (e.type==="complete") s.done=e }
  const all = Object.values(sess), done = all.filter(s=>s.done), times = done.map(s=>s.done.elapsed).sort((x,y)=>x-y);
  const pct = q => times.length ? Math.round(times[Math.min(times.length-1, Math.floor(q*(times.length-1)+.5))]) : null;
  const drop = {}; all.filter(s=>!s.done && s.last).forEach(s=>drop[s.last]=(drop[s.last]||0)+1);
  const shownCount = {}, skipCount = {};
  for (const e of a){ if (e.type==="q_shown") shownCount[e.qid]=(shownCount[e.qid]||0)+1; if (e.type==="q_answer"&&e.skipped) skipCount[e.qid]=(skipCount[e.qid]||0)+1 }
  const ratings = a.filter(e=>e.type==="rating" && e.fit!=null), hits = ratings.filter(e=>(e.fit>=60)===(e.v>0)).length;
  return { sessions:all.length, completed:done.length, completion_rate: all.length ? Math.round(done.length/all.length*100) : null,
    median_s:pct(.5), p90_s:pct(.9), p95_s:pct(.95), avg_answered: done.length ? +(done.reduce((x,s)=>x+s.answered,0)/done.length).toFixed(1) : null,
    over_limit: done.filter(s=>s.done.elapsed>240 || s.done.asked>14).length,
    dropoff_by_question:drop, skip_rate_by_question:Object.fromEntries(Object.keys(skipCount).map(q=>[q,Math.round(skipCount[q]/shownCount[q]*100)+"%"])),
    corrections:a.filter(e=>e.type==="edit").length, rated_nights:ratings.length, fit_predicted_rating: ratings.length ? Math.round(hits/ratings.length*100)+"%" : null,
    by_arm: Object.fromEntries(["B","C"].map(k=>[k,{ sessions:all.filter(s=>s.arm===k).length, completed:done.filter(s=>s.arm===k).length }])) };
}

window.AmyPrefs = { QBY, LIMITS, MODEL, estSeconds, buildState, computeProfile, nextQuestion, bwsItems, matchVector, summarize, log, analytics };
})();
