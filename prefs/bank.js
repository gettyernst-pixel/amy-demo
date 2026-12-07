/* =====================================================================
   Amy preference discovery: QUESTION BANK (version 1.0)
   10 core questions + 20 adaptive questions, as specified.
   Each option lists the evidence it carries, used by engine.js:
     ["bin", dim, pole, ctx, w]  a choice on a two-sided trade-off. pole 1 = the dimension's first side.
     ["cat", key, w]             positive evidence for an interest, motive, setting, taste...
     ["neg", key]                a self-reported dislike (soft negative preference)
   src: "behavior" = what the person actually did; "hypothetical" = what they would choose.
   fixed: true keeps an option (like "Something else") at the end when options are shuffled.
   Unchosen options are never written as dislikes.
   ===================================================================== */
(function(){
const Q = [
/* ---------------- Core ---------------- */
{ id:1, core:true, type:"single", src:"behavior", prompt:"Think about your last genuinely enjoyable free afternoon. What were you doing?",
  options:[
    { id:"explore", label:"Exploring somewhere new", ev:[["cat","m:curiosity"],["cat","m:adventure",.5]] },
    { id:"people",  label:"Spending time with other people", ev:[["cat","i:social"],["cat","m:connection"]] },
    { id:"project", label:"Working on something I was interested in", ev:[["cat","i:learning",.5],["cat","i:creative",.5],["cat","m:achievement"]] },
    { id:"active",  label:"Being active or spending time outdoors", ev:[["cat","i:nature",.5],["cat","i:sports",.5],["bin","active",1,"behavior"]] },
    { id:"relax",   label:"Relaxing and doing very little", ev:[["cat","i:wellness"],["cat","m:comfort"],["bin","active",0,"behavior"]] },
    { id:"none",    label:"Something else / I can't remember", ev:[], fixed:true, noEvidence:true },
  ]},
{ id:2, core:true, type:"single", prompt:"You unexpectedly have an entire evening to yourself. Which sounds most appealing?",
  options:[
    { id:"food",    label:"Discovering an interesting restaurant or food market", ev:[["cat","i:food"],["cat","m:enjoyment",.5]] },
    { id:"culture", label:"An exhibition, performance or cultural event", ev:[["cat","i:arts"],["cat","i:music",.5]] },
    { id:"active",  label:"Going outdoors or doing something active", ev:[["cat","i:nature",.5],["cat","i:sports",.5],["bin","active",1,"evening"]] },
    { id:"people",  label:"Meeting interesting people", ev:[["cat","i:social"],["cat","m:connection"]] },
    { id:"learn",   label:"Learning or creating something", ev:[["cat","i:learning",.5],["cat","i:creative",.5],["cat","m:curiosity",.5]] },
    { id:"quiet",   label:"A quiet, comfortable evening", ev:[["cat","i:wellness"],["cat","m:comfort"],["bin","active",0,"evening"]] },
  ]},
{ id:3, core:true, type:"binary", prompt:"You're choosing somewhere to eat. Similar prices, similar quality. Which do you pick?",
  options:[
    { id:"new",  label:"A new place I've never tried", ev:[["bin","novelty",1,"dining"]] },
    { id:"know", label:"A place I already know I love", ev:[["bin","novelty",0,"dining"]] },
  ]},
{ id:4, core:true, type:"single", prompt:"Which invitation would you be more excited to receive?",
  options:[
    { id:"small",  label:"A relaxed dinner with a small group of interesting people", ev:[["cat","g:small"],["cat","i:social",.5],["cat","i:food",.3]] },
    { id:"lively", label:"A lively event with lots of people and new faces", ev:[["cat","g:large"],["cat","i:social",.5],["bin","lively",1,"social"]] },
    { id:"solo",   label:"An interesting experience I can enjoy on my own", ev:[["cat","g:solo"],["cat","m:independence"]] },
    { id:"pair",   label:"A quiet evening with one person I'm close to", ev:[["cat","g:pair"],["bin","lively",0,"social"]] },
  ]},
{ id:5, core:true, type:"binary", prompt:"You're planning a special evening. Both options are affordable. Which would you normally choose?",
  options:[
    { id:"premium", label:"A memorable premium experience that costs more", ev:[["bin","premium",1,"special evening"]] },
    { id:"value",   label:"A great experience at a reasonable price, leaving money for something else", ev:[["bin","premium",0,"special evening"]] },
  ]},
{ id:6, core:true, type:"binary", prompt:"You arrive in a new city with a whole day free. What sounds better?",
  options:[
    { id:"spont", label:"Exploring spontaneously and seeing where the day goes", ev:[["bin","spontaneity",1,"travel"]] },
    { id:"plan",  label:"A carefully chosen plan of the best places to visit", ev:[["bin","spontaneity",0,"travel"]] },
  ]},
{ id:7, core:true, type:"binary", prompt:"Two equally appealing places: one nearby, one more unusual but 40 minutes away. Which do you choose?",
  options:[
    { id:"near", label:"The convenient one nearby", ev:[["bin","discovery",0,"getting there"]] },
    { id:"far",  label:"The more unusual one farther away", ev:[["bin","discovery",1,"getting there"]] },
  ]},
{ id:8, core:true, type:"single", prompt:"Someone gives you a free experience for your birthday. Which do you choose?",
  options:[
    { id:"adv",   label:"An unforgettable adventure", ev:[["cat","m:adventure"]] },
    { id:"learn", label:"A chance to learn something fascinating", ev:[["cat","m:growth"],["cat","m:curiosity",.5],["cat","i:learning",.5]] },
    { id:"relax", label:"A beautiful, relaxing experience", ev:[["cat","m:comfort"],["cat","i:wellness",.5]] },
    { id:"share", label:"An incredible experience shared with people I like", ev:[["cat","m:connection"],["cat","i:social",.5]] },
  ]},
{ id:9, core:true, type:"binary", prompt:"You're somewhere for the first time. Which recommendation interests you more?",
  options:[
    { id:"iconic", label:"An iconic, highly rated place everyone recommends", ev:[["bin","authenticity",0,"travel"]] },
    { id:"local",  label:"A lesser-known place locals genuinely enjoy", ev:[["bin","authenticity",1,"travel"]] },
  ]},
{ id:10, core:true, type:"multi", max:2, prompt:"What tends to ruin an otherwise enjoyable experience for you?", hint:"Pick up to two",
  options:[
    { id:"crowds", label:"Large crowds", ev:[["neg","crowds"]] },
    { id:"noise",  label:"Too much noise", ev:[["neg","noise"]] },
    { id:"wait",   label:"Long waiting times", ev:[["neg","waiting"]] },
    { id:"value",  label:"Poor value for money", ev:[["neg","value"]] },
    { id:"rules",  label:"Too much structure or too many rules", ev:[["neg","structure"]] },
    { id:"travel", label:"Having to travel too far", ev:[["neg","travel"]] },
    { id:"effort", label:"Too much physical effort", ev:[["neg","effort"]] },
    { id:"none",   label:"None of these", ev:[], fixed:true, exclusive:true },
  ]},

/* ---------------- Adaptive bank (max 4 are asked) ---------------- */
{ id:11, type:"binary", prompt:"You have a free weekend. Which sounds more appealing?",
  options:[ { id:"new", label:"Somewhere I've never been", ev:[["bin","novelty",1,"travel"]] }, { id:"known", label:"Somewhere I know I enjoy", ev:[["bin","novelty",0,"travel"]] } ]},
{ id:12, type:"binary", prompt:"You have an unexpected hour to fill. What would you rather do?",
  options:[ { id:"fascinate", label:"Discover something fascinating I know nothing about", ev:[["bin","stimulation",1,"free hour"],["cat","m:curiosity",.5]] },
            { id:"easy", label:"Enjoy something entertaining without thinking too much", ev:[["bin","stimulation",0,"free hour"],["cat","m:enjoyment",.5]] } ]},
{ id:13, type:"binary", prompt:"After a particularly demanding week, what sounds more restorative?",
  options:[ { id:"people", label:"Time with people whose company I enjoy", ev:[["bin","social_energy",1,"recovery"]] }, { id:"alone", label:"Uninterrupted time to myself", ev:[["bin","social_energy",0,"recovery"]] } ]},
{ id:14, type:"single", visual:true, prompt:"Which environment would you most enjoy spending time in?",
  options:[ { id:"min", label:"Minimalist, elegant and understated", swatch:"min", ev:[["cat","a:minimal"]] },
            { id:"his", label:"Historic, warm and traditional", swatch:"his", ev:[["cat","a:historic"]] },
            { id:"bold", label:"Bold, creative and unconventional", swatch:"bold", ev:[["cat","a:bold"],["cat","m:creativity",.3]] },
            { id:"nat", label:"Natural, peaceful and organic", swatch:"nat", ev:[["cat","a:natural"],["cat","i:nature",.3]] } ]},
{ id:15, type:"binary", prompt:"Both experiences take two hours. Which would you prefer?",
  options:[ { id:"active", label:"An active outdoor experience", ev:[["bin","active",1,"two hours"]] }, { id:"relaxed", label:"A comfortable, relaxed experience", ev:[["bin","active",0,"two hours"]] } ]},
{ id:16, type:"binary", prompt:"Two experiences of similar quality: one costs $30 and is fairly standard, the other $60 and more distinctive. Which do you choose?",
  options:[ { id:"30", label:"The $30 experience", ev:[["bin","premium",0,"price trade-off"]] }, { id:"60", label:"The $60 experience", ev:[["bin","premium",1,"price trade-off"]] } ]},
{ id:17, type:"binary", prompt:"Which would you rather discover while travelling?",
  options:[ { id:"famous", label:"A famous place with an excellent reputation", ev:[["bin","authenticity",0,"businesses"]] }, { id:"indie", label:"A small independent place with an interesting story", ev:[["bin","authenticity",1,"businesses"]] } ]},
{ id:18, type:"single", prompt:"You receive free tickets. Which would you use?",
  options:[ { id:"art", label:"A contemporary art exhibition", ev:[["cat","cul:art"],["cat","i:arts",.5]] },
            { id:"history", label:"A historical museum", ev:[["cat","cul:history"],["cat","i:learning",.3],["cat","i:arts",.3]] },
            { id:"music", label:"A live music performance", ev:[["cat","cul:live_music"],["cat","i:music"]] },
            { id:"stage", label:"A theatre or film event", ev:[["cat","cul:stage"],["cat","i:arts",.5]] } ]},
{ id:19, type:"single", prompt:"Which food experience sounds most exciting?",
  options:[ { id:"intl", label:"Trying an unfamiliar international cuisine", ev:[["cat","food:international"],["cat","i:food",.5],["bin","novelty",1,"food",.5]] },
            { id:"trad", label:"Enjoying a favourite traditional dish", ev:[["cat","food:traditional"],["cat","i:food",.5],["bin","novelty",0,"food",.5]] },
            { id:"fine", label:"Creative fine dining", ev:[["cat","food:fine"],["cat","i:food",.5],["bin","premium",1,"food",.5]] },
            { id:"street", label:"Authentic street food", ev:[["cat","food:street"],["cat","i:food",.5],["bin","authenticity",1,"food",.5]] } ]},
{ id:20, type:"binary", prompt:"Both options are safe. One is highly predictable; the other could be surprisingly amazing or a bit disappointing. Which do you choose?",
  options:[ { id:"pred", label:"The predictable experience", ev:[["bin","risk",0,"leisure"]] }, { id:"extra", label:"The potentially extraordinary one", ev:[["bin","risk",1,"leisure"]] } ]},
{ id:21, type:"binary", prompt:"You can attend the same event in two settings. Which do you prefer?",
  options:[ { id:"lively", label:"Lively and energetic, with lots of people", ev:[["bin","lively",1,"events"]] }, { id:"quiet", label:"Quieter and more intimate, with fewer people", ev:[["bin","lively",0,"events"]] } ]},
{ id:22, type:"binary", prompt:"A friend suggests an interesting last-minute plan. What would you normally prefer?",
  options:[ { id:"join", label:"Joining spontaneously", ev:[["bin","spontaneity",1,"social plans"]] }, { id:"later", label:"Planning it for another day", ev:[["bin","spontaneity",0,"social plans"]] } ]},
{ id:23, type:"binary", prompt:"Which workshop would you rather attend?",
  options:[ { id:"orig", label:"Creating something original from scratch", ev:[["bin","creative_mode",1,"workshop"],["cat","i:creative",.5]] }, { id:"master", label:"Mastering an established technique", ev:[["bin","creative_mode",0,"workshop"],["cat","m:achievement",.5]] } ]},
{ id:24, type:"binary", prompt:"You get a free afternoon experience. Which would you choose?",
  options:[ { id:"skill", label:"Something that teaches me a new skill", ev:[["bin","growth",1,"afternoon"],["cat","m:growth",.5]] }, { id:"enjoy", label:"Something purely enjoyable and relaxing", ev:[["bin","growth",0,"afternoon"],["cat","m:comfort",.5]] } ]},
{ id:25, type:"single", prompt:"Where would you most enjoy spending a free afternoon?",
  options:[ { id:"urban", label:"A vibrant urban neighbourhood", ev:[["cat","env:urban"]] }, { id:"nature", label:"A quiet natural environment", ev:[["cat","env:nature"],["cat","i:nature",.5]] },
            { id:"historic", label:"A historic architectural district", ev:[["cat","env:historic"],["cat","i:arts",.3]] }, { id:"indoor", label:"A comfortable indoor setting", ev:[["cat","env:indoor"],["cat","m:comfort",.3]] } ]},
{ id:26, type:"binary", prompt:"Which kind of day sounds more satisfying?",
  options:[ { id:"packed", label:"A day packed with different experiences", ev:[["bin","pace",1,"day"],["cat","m:variety",.5]] }, { id:"slow", label:"A slower day with one or two meaningful experiences", ev:[["bin","pace",0,"day"]] } ]},
{ id:27, type:"single", src:"behavior", prompt:"Over the last month, what did you spend the most free time doing?",
  options:[ { id:"people", label:"Meeting people and socialising", ev:[["cat","i:social"],["cat","m:connection"]] },
            { id:"explore", label:"Exploring places and experiences", ev:[["cat","m:curiosity"],["cat","m:variety",.5]] },
            { id:"learn", label:"Learning or working on personal interests", ev:[["cat","i:learning",.5],["cat","i:creative",.5]] },
            { id:"active", label:"Exercising or being outdoors", ev:[["cat","i:sports",.5],["cat","i:nature",.5],["bin","active",1,"behavior"]] },
            { id:"relax", label:"Watching, listening or relaxing", ev:[["cat","i:wellness",.5],["cat","i:music",.3],["bin","active",0,"behavior"]] },
            { id:"none", label:"None of these / I can't remember", ev:[], fixed:true, noEvidence:true } ]},
{ id:28, type:"single", prompt:"You planned four activities but only have time for one. Which do you keep?",
  options:[ { id:"culture", label:"An interesting cultural experience", ev:[["cat","i:arts"]] }, { id:"food", label:"A memorable culinary experience", ev:[["cat","i:food"]] },
            { id:"outdoor", label:"An exciting outdoor activity", ev:[["cat","i:nature",.5],["cat","i:sports",.5]] }, { id:"social", label:"A social experience with interesting people", ev:[["cat","i:social"]] } ]},
{ id:29, type:"bws", prompt:"Which would you enjoy most, and which least?",
  pool:[ { id:"neighborhood", label:"Exploring a new neighbourhood", ev:[["cat","m:curiosity"],["cat","env:urban",.5]] },
         { id:"exhibition", label:"Visiting an exhibition", ev:[["cat","i:arts"]] },
         { id:"restaurant", label:"Trying an unfamiliar restaurant", ev:[["cat","i:food"]] },
         { id:"performance", label:"Attending a live performance", ev:[["cat","i:music",.6],["cat","i:arts",.4]] },
         { id:"nature", label:"Spending time in nature", ev:[["cat","i:nature"]] },
         { id:"people", label:"Meeting new people", ev:[["cat","i:social"]] },
         { id:"skill", label:"Learning a new skill", ev:[["cat","i:learning"]] },
         { id:"relax", label:"Relaxing somewhere peaceful", ev:[["cat","i:wellness"]] } ]},
{ id:30, type:"single", prompt:"What matters most when deciding if an experience is worth your time?",
  options:[ { id:"unique", label:"How memorable or unique it is", ev:[["cat","m:variety"],["cat","m:adventure",.5]] },
            { id:"enjoy", label:"How enjoyable and relaxing it is", ev:[["cat","m:enjoyment"],["cat","m:comfort",.5]] },
            { id:"learn", label:"What I can discover or learn", ev:[["cat","m:curiosity"],["cat","m:growth",.5]] },
            { id:"who", label:"Who I can share it with", ev:[["cat","m:connection"]] } ]},
];

/* Two-sided trade-offs. [first side, second side] in plain words. Importance = how much it changes Amy's event picks. */
const DIMS = {
  novelty:{ sides:["new places","familiar favourites"], importance:.5 },
  spontaneity:{ sides:["spontaneous plans","planning ahead"], importance:.4 },
  discovery:{ sides:["the unusual, even if it's farther","convenience"], importance:.4 },
  premium:{ sides:["memorable premium experiences","great value"], importance:.5 },
  authenticity:{ sides:["local, lesser-known places","iconic, well-known places"], importance:.5 },
  social_energy:{ sides:["recharging with people","recharging on your own"], importance:.6 },
  lively:{ sides:["lively, busy atmospheres","quieter, intimate settings"], importance:1 },
  active:{ sides:["active experiences","relaxed experiences"], importance:.6 },
  stimulation:{ sides:["discovering something to think about","easy entertainment"], importance:.5 },
  risk:{ sides:["the chance of something extraordinary","predictable experiences"], importance:.8 },
  pace:{ sides:["packed, varied days","slower days with depth"], importance:.3 },
  creative_mode:{ sides:["creating something original","mastering a technique"], importance:.2 },
  growth:{ sides:["learning new skills","pure enjoyment"], importance:.3 },
};

/* Everything else is a named category. Prefix = group. Importance for Amy's events. */
const KEYS = {
  "i:food":["Food and culinary experiences",1], "i:arts":["Arts and culture",1], "i:music":["Music and entertainment",1], "i:nature":["Nature and the outdoors",.5],
  "i:sports":["Sports and physical activity",.3], "i:learning":["Learning and ideas",.5], "i:shopping":["Shopping and design",.2], "i:wellness":["Relaxation and wellness",.6],
  "i:social":["Social activities",1], "i:creative":["Creative activities",.3],
  "m:curiosity":["Curiosity",.4], "m:growth":["Personal growth",.3], "m:adventure":["Adventure",.4], "m:enjoyment":["Enjoyment",.4], "m:comfort":["Comfort",.4],
  "m:independence":["Independence",.3], "m:connection":["Social connection",.5], "m:achievement":["Achievement",.2], "m:creativity":["Creativity",.2], "m:variety":["Variety",.4],
  "g:small":["Small groups",.7], "g:large":["Big gatherings",.7], "g:solo":["Experiences on your own",.5], "g:pair":["One-to-one time",.7],
  "a:minimal":["Minimalist, elegant places",.3], "a:historic":["Historic, warm places",.3], "a:bold":["Bold, creative places",.3], "a:natural":["Natural, peaceful places",.3],
  "env:urban":["Vibrant neighbourhoods",.4], "env:nature":["Quiet nature",.4], "env:historic":["Historic districts",.4], "env:indoor":["Comfortable indoor spaces",.4],
  "cul:art":["Contemporary art",.9], "cul:history":["History museums",.6], "cul:live_music":["Live music",.9], "cul:stage":["Theatre and film",.9],
  "food:international":["Unfamiliar cuisines",.6], "food:traditional":["Favourite traditional dishes",.6], "food:fine":["Creative fine dining",.6], "food:street":["Street food",.6],
};
const NEG = { crowds:"Large crowds", noise:"Too much noise", waiting:"Long waits", value:"Poor value for money", structure:"Too much structure", travel:"Travelling far", effort:"Lots of physical effort" };

window.AmyBank = { QUESTIONS:Q, DIMS, KEYS, NEG, VERSION:"1.0", CORE_IDS:Q.filter(q=>q.core).map(q=>q.id) };
})();
