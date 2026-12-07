/* Amy's matching: every event gets its own profile, and every questionnaire answer counts.
   Shared by the app (index.html) and the event pipeline (events/profile.mjs).

   1. Profile of an event (all values 0–1):
        i      interests it serves (food, arts, music, nature, sports, learning, wellness, social, creative, shopping)
        cul    culture: live (music), stage (theatre/film), art (contemporary), history
        food   food style: fine, street, intl, trad        look  setting: bold, historic, minimal, natural
        env    surroundings: urban, nature, historic, indoor
        crowd  busy · loud · active (physical) · struct (set programme) · social (mingling with strangers)
        novel  unusual · iconic (famous vs local) · think (something to think about) · size (intimate 0 → huge 1)
        wait   queues · skill (you learn or make something) · cost (free 0 → $250+ 1)
      Built from: what kind of night it is → its title, tags and description → its venue → hard facts
      (price, how many people are going, start time).
   2. Fit for one person = 55% "do they like what this night is" + 45% "does it feel the way they like",
      minus their dislikes. Anything they ruled out ("never") is removed before the draw.            */
(function (root) {
"use strict";
const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x, r2 = x => Math.round(x * 100) / 100;
const NUM = ["crowd","loud","active","struct","social","novel","iconic","think","size","wait","skill","cost"];
const NEST = ["i","cul","food","look","env"];
const DEF = { crowd:.45, loud:.45, active:.15, struct:.5, social:.4, novel:.4, iconic:.4, think:.3, size:.4, wait:.2, skill:0, cost:.4 };

/* ---------- 1a. What each kind of night is like before we know anything else ---------- */
const BASE = {
  jazz:      { i:{music:.8,arts:.4}, cul:{live:1}, crowd:.35, loud:.4, active:.1, struct:.5, social:.25, novel:.35, iconic:.5, think:.45, size:.2, look:{historic:.5} },
  comedy:    { i:{music:.6,social:.3}, cul:{stage:.6}, crowd:.6, loud:.6, active:.1, struct:.6, social:.3, think:.2, size:.35 },
  music:     { i:{music:1}, cul:{live:1}, crowd:.55, loud:.7, active:.25, struct:.4, social:.35, think:.2, size:.5 },
  theater:   { i:{arts:1}, cul:{stage:1}, crowd:.5, loud:.3, active:.05, struct:.9, social:.1, iconic:.5, think:.55, size:.5, look:{historic:.5} },
  food:      { i:{food:1,social:.3}, crowd:.3, loud:.35, active:.05, struct:.5, social:.45, novel:.45, think:.2, size:.2, food:{intl:.4,trad:.4} },
  drinks:    { i:{food:.5,social:.7}, crowd:.55, loud:.6, active:.1, struct:.2, social:.7, novel:.3, size:.4 },
  games:     { i:{social:.7,learning:.4}, crowd:.5, loud:.6, active:.1, struct:.7, social:.7, think:.5, size:.3 },
  classical: { i:{arts:.7,music:.6}, cul:{live:.8}, crowd:.5, loud:.1, active:.05, struct:.95, social:.1, iconic:.6, think:.6, size:.55, look:{historic:.7} },
  views:     { i:{wellness:.5,nature:.4,social:.3}, crowd:.4, loud:.3, active:.2, struct:.2, social:.3, iconic:.6, think:.1, env:{urban:.9,nature:.2} },
  art:       { i:{arts:1,learning:.3,creative:.2}, cul:{art:1}, crowd:.35, loud:.2, active:.2, struct:.4, novel:.6, think:.6, size:.3, look:{bold:.5,minimal:.4} },
  museum:    { i:{arts:.9,learning:.7}, cul:{art:.5,history:.5}, crowd:.35, loud:.1, active:.3, struct:.3, social:.15, novel:.3, iconic:.7, think:.7, size:.45, wait:.3, look:{historic:.5,minimal:.3} },
  talk:      { i:{learning:1,social:.3}, crowd:.35, loud:.15, active:.05, struct:.8, novel:.5, think:.9, size:.3 },
  sports:    { i:{sports:1,social:.3}, crowd:.95, loud:.95, active:.3, struct:.6, social:.3, iconic:.8, think:.1, size:.95, wait:.7 },
  fitness:   { i:{wellness:.8,sports:.7,nature:.2}, crowd:.3, loud:.4, active:.95, struct:.6, social:.4, novel:.3, size:.3 },
  social:    { i:{social:1,music:.2,food:.2}, crowd:.65, loud:.65, active:.3, struct:.2, social:.9, size:.5 },
};

/* ---------- 1b. What the title, tags and description say (first match with a cat can fix the kind of night) ----------
   [pattern, changes, titleOnly]. Numbers pull the value towards them; nested values raise it (0 lowers it).      */
const SPORT = /\b(knicks|rangers|nets|islanders|liberty|yankees|mets|giants|jets|devils|nba|nhl|nfl|ncaa|wnba|wwe|ufc|boxing|hockey|wrestling|basketball|hoops|soccer|tennis|baseball)\b/;
// alcohol: in the title or tags, or clearly in the description
const ALC_STRONG = /\b(open bar|cocktails?|wine|beer|champagne|bottle service|bar crawl|pub crawl|happy hour|brewery|tequila|whisk(e)?y|mezcal|sake|drinks?|21\s*\+)\b/;
const ALC_WEAK = /\b(open bar|bottle service|champagne toast|wine tasting|beer tasting|bar crawl|pub crawl|happy hour|drink specials|bottomless|21\s*\+)\b/;
const RULES = [
  [/\b(yoga|meditation|sound bath|breathwork|reiki|mindful(ness)?|journaling|tea ceremony|pilates)\b/, { cat:"fitness", i:{wellness:1}, loud:.05, crowd:.2, active:.45, think:.25, social:.25, size:.15 }],
  [/\b(run club|running|5k|cycling|bike ride|hike|hiking|climbing|bouldering|skating|pickleball|volleyball|dance class|salsa class|bachata class|beginner ballet|ballet class|swing dance|line dancing|workout|bootcamp)\b/,
    { cat:"fitness", i:{sports:.8,wellness:.4}, active:.95, social:.55, loud:.4 }],
  [/\b(dj|djs|nightclub|night club|club night|rave|techno|house music|afro ?beats?|amapiano|reggaeton|dancehall|soca|bachata|bollywood|hip ?hop|r&b|rnb|top 40|edm|dance party|day party|after ?party|nightlife|hookah|twerk)\b/,
    { i:{music:.7,social:.7}, crowd:.85, loud:.9, active:.6, struct:.1, social:.75, think:.05, size:.55, look:{bold:.5} }],
  [/\b(rock|punk|metal|emo|grunge|shoegaze|garage rock)\b/, { i:{music:.9}, cul:{live:1}, crowd:.7, loud:.85, active:.45, look:{bold:.5} }],
  [/\b(acoustic|singer[- ]songwriter|unplugged|listening room|folk|piano bar)\b/, { i:{music:.9}, cul:{live:1}, crowd:.3, loud:.3, size:.15, social:.2, think:.35 }],
  [/\b(jazz|bebop|big band|swing band)\b/, { cat:"jazz", i:{music:.8,arts:.4}, cul:{live:1}, loud:.4, crowd:.35, think:.45, look:{historic:.4} }],
  [/\b(orchestra|symphony|philharmonic|chamber music|choir|choral|opera|string quartet|recital|baroque|bach|mozart|beethoven|handel|messiah|nutcracker|ballet)\b/,
    { cat:"classical", i:{arts:.7,music:.6}, cul:{live:.8}, loud:.12, struct:.95, social:.1, think:.6, look:{historic:.6} }],
  [/\b(concert|live music|live band|gig)\b/, { i:{music:.9}, cul:{live:1} }],
  [/\b(stand[- ]?up|comedy|comedian|comic|roast)\b/, { cat:"comedy", i:{music:.6,social:.3}, cul:{stage:.6}, think:.2, struct:.6 }],
  [/\b(improv|sketch)\b/, { i:{music:.5}, cul:{stage:.6}, novel:.6 }],
  [/\b(musical|broadway|play|theatre|theater|drama|cabaret|burlesque)\b/, { i:{arts:.9}, cul:{stage:1} }, true],
  [/\b(drag)\b/, { i:{music:.5,arts:.4,social:.5}, cul:{stage:.6}, novel:.6, loud:.75, social:.6, look:{bold:.7} }],
  [/\b(magic|magician|mentalist|illusion)\b/, { i:{arts:.4,music:.3}, cul:{stage:.6}, novel:.6, think:.35 }],
  [/\b(film|screening|cinema|movie|documentary)\b/, { i:{arts:.6}, cul:{stage:.8}, struct:.85, social:.15, loud:.3, think:.5 }],
  [/\b(immersive|interactive|experiential|installation)\b/, { i:{arts:.6}, novel:.8, active:.4, social:.4 }],
  [/\b(talk|lecture|panel|fireside|seminar|keynote|conversation with|q&a|symposium)\b/, { cat:"talk", i:{learning:.9}, think:.85, struct:.8, loud:.15 }],
  [/\b(book|reading|poetry|poet|author|literary|writers?)\b/, { i:{learning:.7,arts:.5}, think:.8, loud:.1, crowd:.2, size:.15 }],
  [/\b(networking|founders?|startups?|entrepreneurs?|ai|tech|technology|vc|investors?|career|professionals?)\b/, { i:{learning:.6,social:.7}, social:.85, think:.65, struct:.55, loud:.35, crowd:.5 }],
  [/\b(trivia|quiz|game night|board games?|bingo|karaoke|mahjong|chess)\b/, { cat:"games", i:{social:.7,learning:.3}, struct:.7, social:.7, think:.45 }],
  [/\b(cooking class|baking class|pasta making|dumpling making|mixology class|cocktail class)\b/, { cat:"food", i:{food:.9,creative:.6}, skill:.9, size:.15 }],
  [/\b(make your own|diy|craft|crafting|embroider(y)?|knit(ting)?|crochet|pottery|ceramics|clay|candle making|terrarium|paint and sip|sip and paint|sip & paint|figure drawing|calligraphy|ornaments?|collage|printmaking|watercolou?r|magnets? making)\b/,
    { cat:"art", i:{creative:.9,arts:.4}, skill:.9, active:.35, struct:.7, social:.55, think:.4, size:.15, novel:.6, crowd:.25, loud:.25 }],
  [/\b(workshop|masterclass|class|training|hands-on|learn to|beginners?|study group|lesson)\b/, { i:{learning:.6}, skill:.8, struct:.7, social:.5, size:.2, crowd:.25, loud:.25 }],
  [/\b(wine|tasting|sommelier|sake|whisk(e)?y|mezcal)\b/, { i:{food:.8,social:.5}, food:{fine:.5}, think:.35 }],
  [/\b(cocktails?|happy hour|bar crawl|pub crawl|beer|brewery|speakeasy)\b/, { i:{food:.4,social:.7}, social:.7, crowd:.55, loud:.6 }],
  [/\b(dinner|supper club|chef|tasting menu|omakase|prix fixe|dining|brunch|feast)\b/, { i:{food:1,social:.4}, size:.2, social:.5 }],
  [/\b(tasting menu|omakase|michelin|chef'?s table|fine dining|caviar|champagne)\b/, { food:{fine:.9}, cost:.85, iconic:.5, look:{minimal:.5} }],
  [/\b(street food|night market|food hall|food market|food fest(ival)?|food truck|smorgasburg)\b/, { cat:"food", i:{food:.9}, food:{street:.9}, crowd:.65, struct:.1, novel:.5, social:.5 }],
  [/\b(market|mercado|bazaar|pop-up shop|vintage|flea|makers)\b/, { i:{shopping:.8,social:.4}, crowd:.6, struct:.1, active:.35, social:.45 }],
  [/\b(pizza|bbq|barbecue|burgers?|wings|comfort food|soul food|diner|tacos?)\b/, { i:{food:.8}, food:{trad:.7} }],
  [/\b(korean|thai|japanese|ethiopian|indian|mexican|peruvian|vietnamese|filipino|lebanese|nigerian|caribbean|jamaican|georgian|sichuan|szechuan|dim sum|ramen|sushi|dumplings?)\b/, { food:{intl:.8} }],
  [SPORT, { cat:"sports", i:{sports:1} }, true],
  [/\b(rooftop|skyline|observation deck|sunset)\b/, { i:{wellness:.3}, iconic:.5, env:{urban:.9}, look:{minimal:.3} }],
  [/\b(boat|cruise|yacht|harbor)\b/, { novel:.7, crowd:.65, cost:.6, env:{nature:.3} }],
  [/\b(park|garden|botanical|outdoors?|nature walk|bird ?watching|forest|beach)\b/, { i:{nature:.8}, env:{nature:.8,indoor:0}, look:{natural:.7} }],
  [/\b(walking tour|history|historic|landmark|heritage)\b/, { cul:{history:.7}, i:{learning:.6}, think:.65, look:{historic:.5} }],
  [/\b(gallery|exhibition|exhibit|art opening|vernissage|artist talk|contemporary art|art show)\b/, { cat:"art", i:{arts:.9}, cul:{art:1}, think:.6, look:{minimal:.4,bold:.4} }],
  [/\b(festival|fest|expo|convention)\b/, { crowd:.9, size:.9, struct:.25, wait:.6, novel:.5 }],
  [/\b(gala|black tie|vip|luxury|exclusive|bottle service)\b/, { cost:.85, iconic:.55, look:{minimal:.5} }],
  [/\b(new year[’']?s eve|nye|countdown)\b/, { crowd:.9, loud:.85, social:.75, cost:.65, iconic:.5, active:.55 }],
  [/\b(christmas|holiday|santa|hanukkah|kwanzaa|ugly sweater)\b/, { social:.55, iconic:.45 }],
  [/\b(open mic|open-mic)\b/, { novel:.7, iconic:.05, size:.15, social:.45, struct:.4 }],
  [/\b(speed friending|mixer|meetup|meet-up|social club|community)\b/, { i:{social:.9}, social:.9, struct:.4, size:.3 }],
  [/\b(secret|hidden|underground|warehouse|basement|diy venue)\b/, { novel:.75, iconic:.1, look:{bold:.6} }],
  [/\b(iconic|legendary|world[- ]famous)\b/, { iconic:.85 }],
  [/\b(pay[- ]what[- ]you[- ](wish|can)|free admission|free entry|no cover)\b/, { cost:.05 }, true],
];

/* ---------- 1c. NYC venues: a venue says a lot about scale, fame and feel (used for Ticketmaster above all,
   whose event pages are closed to us). First match with a cat fixes the kind of night. ---------- */
const BROADWAY = /new amsterdam theatre|shubert theatre|richard rodgers|music box theatre|belasco|neil simon|eugene o'?neill|booth theatre|john golden|nederlander theatre|minskoff|palace theatre|hudson theatre|ambassador theatre|gershwin theatre|lyceum theatre|imperial theatre|samuel j\.? friedman|bernard b\.? jacobs|james earl jones|broadway theatre|ethel barrymore|circle in the square|st\.? james theatre|broadhurst|gerald schoenfeld|august wilson|lena horne|marquis theatre|lunt-fontanne|al hirschfeld|winter garden|majestic theatre|longacre|walter kerr|stephen sondheim|hayes theater|studio 54|vivian beaumont|todd haimes/;
const VENUES = [
  [/madison square garden|barclays center|ubs arena|prudential center/, { cost:.8, size:1, crowd:1, loud:1, iconic:.95, wait:.8, struct:.7, social:.3, think:.05, look:{bold:.3} }],
  [/yankee stadium|citi field|metlife stadium/, { cost:.75, size:1, crowd:1, loud:1, iconic:1, wait:.8, social:.3, think:.05, env:{indoor:0} }],
  [/radio city/, { cost:.7, size:.85, crowd:.85, loud:.6, iconic:1, wait:.6, look:{historic:.9}, env:{historic:.7} }],
  [/beacon theatre|kings theatre|apollo theater|the town hall|united palace/, { cost:.65, size:.7, crowd:.7, iconic:.85, look:{historic:.9}, env:{historic:.6} }],
  [/carnegie hall|david geffen hall|metropolitan opera|lincoln center|alice tully|rose theater|appel room|koch theater/,
    { cost:.75, iconic:.95, size:.75, struct:.95, loud:.15, social:.1, think:.6, look:{historic:.7,minimal:.3} }],
  [/smalls jazz|mezzrow|smoke jazz/, { cost:.5, cat:"jazz", i:{music:.8,arts:.4}, cul:{live:1}, size:.07, crowd:.55, loud:.4, iconic:.45, novel:.4, social:.3, look:{historic:.6} }],
  [/birdland/, { cost:.62, cat:"jazz", i:{music:.8,arts:.4}, cul:{live:1}, size:.25, crowd:.45, loud:.4, iconic:.85, look:{historic:.7} }],
  [/blue note|village vanguard|dizzy'?s|jazz standard/, { cost:.66, cat:"jazz", i:{music:.8,arts:.4}, cul:{live:1}, size:.25, crowd:.45, loud:.4, iconic:.9, look:{historic:.6} }],
  [/jazzcultural|brownstone ?jazz|jazz gallery|bar lunatico|minton/, { cost:.4, cat:"jazz", i:{music:.8,arts:.4}, cul:{live:1}, size:.08, crowd:.35, iconic:.15, novel:.65, social:.4 }],
  [/nightclub|night club|dramma|nexo|bowery palace|wild horses|lavo|marquee|paradise club|elsewhere|knockdown|nowadays|good room|avant gardner|brooklyn mirage|le bain|house of yes/,
    { cost:.5, i:{music:.7,social:.7}, crowd:.9, loud:.95, active:.65, social:.8, struct:.1, think:.05, look:{bold:.6} }],
  [BROADWAY, { cost:.87, cat:"theater", i:{arts:1}, cul:{stage:1}, iconic:.92, size:.6, struct:.95, crowd:.6, social:.1, wait:.4, look:{historic:.85}, env:{historic:.6} }],
  [/new world stages|westside theatre|orpheum theatre|lucille lortel|astor place theatre|greenwich house|mitzi e\.? newhouse|studio seaview|the theater center|daryl roth|minetta lane|soho playhouse|cherry lane|playwrights horizons|signature theatre|atlantic theater|public theater|vineyard theatre|new york theatre workshop|st\.? luke'?s theatre|actors temple/,
    { cost:.68, cat:"theater", i:{arts:.95}, cul:{stage:1}, iconic:.4, size:.25, struct:.9, social:.1, novel:.55, think:.55 }],
  [/la mama|national sawdust|pioneer works|performance space new york/, { cost:.45, cat:"theater", i:{arts:.9}, cul:{stage:.8}, novel:.9, iconic:.3, think:.85, size:.2, look:{bold:.7} }],
  [/mercury lounge|baby'?s all right|union pool|pianos|rockwood|arlene'?s grocery|bowery electric|sultan room|purgatory|trans-pecos|berlin/,
    { cat:"music", cost:.4, size:.12, crowd:.6, loud:.8, iconic:.3, novel:.6, look:{bold:.4} }],
  [/bowery ballroom|music hall of williamsburg|le poisson rouge|the bell house|warsaw|racket|knitting factory|city winery|gramercy theatre|sony hall|irving plaza|webster hall|brooklyn bowl/,
    { cat:"music", cost:.55, size:.4, crowd:.7, loud:.8, iconic:.5 }],
  [/terminal 5|brooklyn steel|hammerstein|brooklyn paramount/, { cat:"music", cost:.62, size:.7, crowd:.85, loud:.9, iconic:.55 }],
  [/balloon museum/, { cost:.6, cat:"art", i:{arts:.6}, novel:.75, active:.35, social:.4, iconic:.35, look:{bold:.7} }],
  [/comedy cellar|gotham comedy|comedy club|the stand\b(?!ard)|eastville|stand up ny|westside comedy|grisly pear|tiny cupboard|comic strip|the comedy shop|new york comedy/,
    { cost:.45, cat:"comedy", i:{music:.6,social:.3}, cul:{stage:.6}, size:.2, crowd:.6, iconic:.5, struct:.6 }],
  [/whitney|guggenheim|moma|museum of modern art|new museum|metropolitan museum|brooklyn museum|cooper hewitt|jewish museum|museum of arts and design|frick|neue galerie|noguchi/,
    { cat:"museum", i:{arts:.9,learning:.6}, cul:{art:.7}, iconic:.75, size:.45, crowd:.4, loud:.1, think:.7, struct:.3, social:.15, look:{minimal:.5} }],
  [/museum of the city of new york|new-york historical|tenement museum|jewish museum|fraunces/, { cul:{history:.9}, look:{historic:.7} }],
];
const SOURCE_FAME = { ticketmaster:.6, eventbrite:.25, luma:.2, partiful:.15, museum:.75 };   // big promoted shows vs community events

function blank(cat) {
  const b = BASE[cat] || BASE.social, p = { i:{}, cul:{}, food:{}, look:{}, env:{ urban:.6, indoor:.8 } };
  for (const k of NUM) p[k] = b[k] ?? DEF[k];
  for (const k of NEST) Object.assign(p[k], b[k] || {});
  return p;
}
function apply(p, rule, w) {
  for (const k in rule) { const v = rule[k]; if (k === "cat") continue;
    if (typeof v === "object") { for (const j in v) p[k][j] = v[j] === 0 ? (p[k][j] || 0) * (1 - w) : Math.max(p[k][j] || 0, v[j] * (w < .6 ? .4 : 1)) }
    else p[k] += (v - p[k]) * w }
}
const nyHour = iso => { if (!iso) return null; const d = new Date(iso); if (isNaN(d)) return null;
  return +d.toLocaleString("en-US", { hour:"numeric", hourCycle:"h23", timeZone:"America/New_York" }) };
function pack(p) {
  const o = {}; for (const k of NUM) o[k] = r2(clamp(p[k]));
  for (const k of NEST) { const n = {}; for (const j in p[k]) if (p[k][j] > .04) n[j] = r2(clamp(p[k][j])); if (Object.keys(n).length) o[k] = n }
  return o;
}
function unpack(o) { const p = { i:{}, cul:{}, food:{}, look:{}, env:{} }; for (const k of NUM) p[k] = o[k] ?? DEF[k]; for (const k of NEST) Object.assign(p[k], o[k] || {}); return p }

/* Build an event's profile. ev: {cat, title|name, venue, source, price_min|price, is_free, starts_at|start};
   x: extra detail {text, tags, guests}. Returns {p (packed), cat (possibly corrected)}. */
function build(ev, x = {}) {
  const title = ev.title || ev.name || "", vtx = (ev.venue || "").toLowerCase().trim();
  const strong = (title + " | " + (x.tags || []).join(" ")).toLowerCase(), weak = (x.text || "").toLowerCase();
  let cat = BASE[ev.cat] ? ev.cat : "social", fix = null;
  for (const [re, r] of VENUES) if (r.cat && re.test(vtx)) { fix = r.cat; break }
  if (!fix) for (const [re, r] of RULES) if (r.cat && re.test(strong)) { fix = r.cat; break }
  if (fix && BASE[fix]) cat = fix;
  if (cat === "sports" && !SPORT.test(strong) && !/stadium|arena|garden|barclays|citi field/.test(vtx)) cat = "social";   // e.g. "5SOS vs 1D" is a party
  const alc = !!ev.alc || ALC_STRONG.test(strong) || ALC_WEAK.test(weak);
  const p = blank(cat);
  if (SOURCE_FAME[ev.source] != null) p.iconic = (p.iconic + SOURCE_FAME[ev.source]) / 2;
  for (const [re, r, titleOnly] of RULES) { if (re.test(strong)) apply(p, r, .75); else if (!titleOnly && weak && re.test(weak)) apply(p, r, .3) }
  for (const [re, r] of VENUES) if (re.test(vtx)) apply(p, r, .85);
  // hard facts beat guesses
  const price = ev.price_min ?? ev.price;
  if (ev.is_free || price === 0) p.cost = 0; else if (price != null && !isNaN(price)) p.cost = clamp((Math.log2(1 + +price) - 2) / 6);   // $15 ≈ .33, $60 ≈ .66, $250 ≈ 1
  if (x.guests > 0) p.size += (clamp((Math.log10(x.guests) - .8) / 2.2) - p.size) * .6;                                            // 10 going ≈ .1, 100 ≈ .55
  const h = nyHour(ev.starts_at || ev.start);
  if (h != null && (h >= 22 || h < 4)) for (const k of ["crowd","loud","social","active"]) p[k] = clamp(p[k] + .12);         // late nights are livelier
  else if (h != null && h <= 18) for (const k of ["crowd","loud"]) p[k] = clamp(p[k] - .08);
  return { p: pack(p), cat, alc };
}
const CACHE = new WeakMap();
const profile = ev => { if (!ev || typeof ev !== "object") return blank("social"); let p = CACHE.get(ev);
  if (!p) { p = ev.p ? unpack(ev.p) : unpack(build(ev).p); CACHE.set(ev, p) } return p };

/* ---------- 2. A person, from the questionnaire ----------
   s: every answer as 0–1 (categories: how much they like it; trade-offs: 1 = the first side, e.g. lively = 1 means lively).
   Older payloads (v2) are converted.                                                                                   */
function person(v) {
  if (!v) return null; if (v.s) return v.s;
  if (v.v === 2) { const s = {}; for (const k in v.i || {}) s["i:" + k] = v.i[k];
    Object.assign(s, { "cul:live_music":v.live, "cul:stage":v.stage, "cul:art":v.art, lively:v.lively, social_energy:v.social, active:v.active,
      risk:v.risk, spontaneity:v.spont, premium:v.premium, "g:small":v.small, "g:large":v.large }); return s }
  return null;
}
const CUL = { live:"cul:live_music", stage:"cul:stage", art:"cul:art", history:"cul:history" };
const FOOD = { fine:"food:fine", street:"food:street", intl:"food:international", trad:"food:traditional" };   // questionnaire names
// what an event offers for each thing a person can say "never" to
function offer(p, key, ev) {
  if (key === "alcohol") return ev && ev.alc ? 1 : 0;
  const [g, k] = key.split(":");
  if (g === "i") return p.i[k] || 0;
  if (g === "cul") return p.cul[{ live_music:"live" }[k] || k] || 0;
  if (g === "food") return p.food[{ international:"intl", traditional:"trad" }[k] || k] || 0; if (g === "a") return p.look[k] || 0; if (g === "env") return p.env[k] || 0;
  if (key === "g:large") return p.size;
  if (g === "neg") return { crowds:p.crowd, noise:p.loud, effort:p.active, structure:p.struct, waiting:p.wait, value:p.cost }[k] ?? 0;
  return 0;
}
function excluded(m, ev) {
  const v = m && m.prefs; if (!v) return false; const p = profile(ev);
  if (ev.alc && (v.excl || []).includes("alcohol")) return true;
  return (v.excl || []).some(k => k !== "alcohol" && offer(p, k, ev) >= .6);
}

/* Each part: [weight, how well it fits 0–1, label for "why this night"] */
function parts(s, p) {
  const traits = [], feel = [];
  const T = (key, w, label, dflt) => { const x = s[key] ?? dflt; if (x != null && w > .02) traits.push([w, x, label || key]) };
  for (const k in p.i) T("i:" + k, p.i[k], "i:" + k, .5);                                              // what it is (no answer = neutral)
  for (const k in p.cul) T(CUL[k], p.cul[k] * .9, CUL[k], .5);
  for (const k in p.food) T(FOOD[k], p.food[k] * .6, FOOD[k]);
  for (const k in p.look) T("a:" + k, p.look[k] * .15, "a:" + k);
  for (const k in p.env) T("env:" + k, p.env[k] * .15, "env:" + k);
  const learn = (p.think + (p.i.learning || 0)) / 2;                                                    // what drives them
  T("m:curiosity", learn * .15); T("m:growth", p.skill * .15); T("m:achievement", p.skill * .1); T("m:creativity", (p.i.creative || 0) * .1);
  T("m:adventure", p.novel * .15); T("m:variety", p.novel * .1); T("m:connection", p.social * .15); T("m:independence", (1 - p.social) * .1);
  T("m:enjoyment", (1 - p.think * .6) * .15); T("m:comfort", (1 - p.novel) * (1 - p.crowd * .5) * .15);
  const close = d => 1 - d - .8 * Math.max(0, d - .3);                                                 // far apart hurts more than a little off
  const F = (key, val, w, label) => { const x = s[key]; if (x != null) feel.push([w, close(Math.abs(x - val)), label || key]) };   // how it feels
  F("lively", .5 * p.crowd + .3 * p.loud + .2 * p.size, 1); F("social_energy", p.social, .6); F("active", p.active, .6); F("spontaneity", 1 - p.struct, .4);
  F("risk", p.novel, .8); F("novelty", p.novel, .5); F("discovery", p.novel, .4); F("authenticity", 1 - p.iconic, .5);
  F("stimulation", p.think, .5); F("growth", p.skill, .3);
  if (s.premium != null) { const d = p.cost - s.premium; feel.push([.5, 1 - (d > 0 ? d : -d * .4), "premium"]) }   // over budget hurts more than under
  const g = [[s["g:pair"], .05], [s["g:small"], .25], [s["g:solo"], .3], [s["g:large"], .85]].filter(x => x[0] != null && x[0] > 0);
  const gw = g.reduce((a, x) => a + x[0], 0); if (gw > 0) feel.push([.7, close(Math.abs(g.reduce((a, x) => a + x[0] * x[1], 0) / gw - p.size)), "size"]);
  return { traits, feel };
}
const avg = a => { let n = 0, d = 0; for (const [w, x] of a) { n += w * x; d += w } return d ? n / d : .5 };
function memberFit(m, ev) {
  const v = m && m.prefs, s = person(v); if (!s) return .5;
  if (excluded(m, ev)) return .02;
  const p = profile(ev), { traits, feel } = parts(s, p), neg = v.neg || [];
  let u = .55 * avg(traits) + .45 * avg(feel);
  if (neg.includes("crowds")) u -= .25 * Math.max(0, p.crowd - .45);
  if (neg.includes("noise")) u -= .25 * Math.max(0, p.loud - .5);
  if (neg.includes("waiting")) u -= .2 * Math.max(0, p.wait - .4);
  if (neg.includes("value")) u -= .15 * Math.max(0, p.cost - .6);
  if (neg.includes("structure")) u -= .15 * Math.max(0, p.struct - .6);
  if (neg.includes("effort")) u -= .25 * Math.max(0, p.active - .45);
  return Math.max(.02, Math.min(1, u));
}

/* ---------- "Why this night": the strongest thing the whole group shares ---------- */
const WORDS = { "i:food":"food", "i:arts":"arts and culture", "i:music":"music and entertainment", "i:nature":"the outdoors", "i:sports":"sport",
  "i:learning":"learning something new", "i:wellness":"calm, restorative time", "i:social":"meeting people", "i:creative":"making things", "i:shopping":"design and shopping",
  "cul:live_music":"live music", "cul:stage":"theatre and film", "cul:art":"contemporary art", "cul:history":"history",
  "food:fine":"creative fine dining", "food:street":"street food", "food:international":"unfamiliar cuisines", "food:traditional":"comfort food",
  lively:["lively, busy places","quieter, intimate places"], risk:["the chance of something extraordinary","predictable nights"],
  stimulation:["something to think about","easy entertainment"], authenticity:["local, lesser-known spots","iconic, well-known places"],
  active:["active nights","relaxed nights"], premium:["memorable splurges","great value"], social_energy:["time with people","quieter company"], size:"the size of the night" };
function why(group, ev, mine) {
  const p = profile(ev), people = group.map(g => ({ g, s: person(g.prefs) })).filter(x => x.s);
  if (!people.length) return "";
  const cand = [];   // [words, how much each person likes it]
  for (const k in p.i) if (p.i[k] >= .5) cand.push([WORDS["i:" + k], x => x["i:" + k]]);
  for (const k in p.cul) if (p.cul[k] >= .5) cand.push([WORDS[CUL[k]], x => x[CUL[k]]]);
  for (const k in p.food) if (p.food[k] >= .5) cand.push([WORDS[FOOD[k]], x => x[FOOD[k]]]);
  const side = (key, val) => { if (val >= .7) cand.push([WORDS[key][0], x => x[key]]); else if (val <= .3) cand.push([WORDS[key][1], x => x[key] == null ? null : 1 - x[key]]) };
  side("lively", p.crowd); side("risk", p.novel); side("stimulation", p.think); side("authenticity", 1 - p.iconic); side("active", p.active); side("social_energy", p.social);
  if (p.cost <= .15) side("premium", 0); else if (p.cost >= .75) side("premium", 1);
  const scored = cand.filter(c => c[0]).map(([words, f]) => { const xs = people.map(x => f(x.s)); return { words, xs, min: Math.min(...xs.map(x => x ?? .5)) } }).sort((a, b) => b.min - a.min);
  if (!scored.length) return "A middle ground that suits everyone's preferences";
  const [a, b] = scored;
  if (a.min >= .6) return `You all lean towards ${a.words}` + (b && b.min >= .6 ? ` and ${b.words}` : "");
  const fans = people.filter((x, i) => (a.xs[i] ?? 0) >= .65).map(x => x.g.id === mine ? "you" : x.g.name);
  if (fans.length) return `${fans.join(" & ").replace(/^you/, "You")} lean${fans.length === 1 && fans[0] !== "you" ? "s" : ""} towards ${a.words}, and it suits everyone's setting`;
  return "A middle ground that suits everyone's preferences";
}

root.AmyMatch = { BASE, build, profile, person, memberFit, excluded, why, parts, offer };
})(typeof window !== "undefined" ? window : globalThis);
