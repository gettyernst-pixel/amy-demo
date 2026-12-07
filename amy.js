/* Amy helpers for the app.
   amy(pose, size, hue, cls, look) returns a live 3D <amy-mascot> (see amy3d.js).
   - Your own Amy (hue 0) wears your look: the colour and hat you picked in "My Amy".
   - Other people's Amys wear their look if we know it, else a colour from their name.
   Very small Amys (logo-sized) use a still picture instead, to save battery.
   setPose(el, pose) changes pose; the 3D model blends into it smoothly.
   Poses: idle, calm, wave, walkin, walk, think, idea, cheer, present, excited. */
(function(){
  const PIC = { idle:"idle", calm:"idle", wave:"welcome", walkin:"welcome", walk:"welcome", think:"research", idea:"idea", cheer:"completed", present:"result", excited:"completed" };
  // colours you can give Amy (the first is her own lime)
  window.AMY_COLORS = [["Lime","#C4E33C"],["Bubblegum","#FF9CC8"],["Lavender","#B9A3FF"],["Sky","#7CCBFF"],["Peach","#FFB27A"],["Mint","#7EE0B5"],["Sunny","#FFD84D"],["Cherry","#FF6B6B"],["Cloud","#F1ECE4"]];
  window.AMY_HATS = [["none","None","⭕"],["party","Party hat","🥳"],["crown","Crown","👑"],["beanie","Beanie","🧶"],["flower","Flower","🌸"],["bow","Bow","🎀"],["halo","Halo","😇"],["sprout","Sprout","🌱"]];
  const HUE_COLOR = { 150:"#7CCBFF", 200:"#FF9CC8", 255:"#B9A3FF", 320:"#FFB27A" };   // other people, by name
  window.myLook = { color:"#C4E33C", hat:"none" };
  const esc = v => String(v||"").replace(/[^#\w-]/g,"");
  window.amy = function(pose="idle", size=160, hue=0, cls="", look=null){
    const mine = !look && !hue, L = look || (mine ? window.myLook : { color:HUE_COLOR[hue] || "#C4E33C", hat:"none" });
    if (size < 50){ const f = hue ? `filter:hue-rotate(${hue}deg) saturate(1.1);` : "";
      return `<img class="amy amy-pic ${cls}" src="mascot/${PIC[pose]||"idle"}.webp" alt="" style="width:${size}px;height:${size}px;object-fit:contain;${f}">` }
    return `<amy-mascot class="amy ${mine?"mine":""} ${cls}" pose="${pose}" color="${esc(L.color)}" hat="${esc(L.hat)}" style="width:${size}px;height:${Math.round(size*1.05)}px"></amy-mascot>`;
  };
  // change your look everywhere at once
  window.setMyLook = function(look){
    window.myLook = { color:look.color || "#C4E33C", hat:look.hat || "none" };
    document.querySelectorAll("amy-mascot.mine").forEach(el => { el.setAttribute("color", window.myLook.color); el.setAttribute("hat", window.myLook.hat) });
  };
  window.setPose = function(el, pose){
    if (!el) return;
    if (el.tagName === "IMG") { el.src = `mascot/${PIC[pose]||"idle"}.webp`; return }
    el.setAttribute("pose", pose);
  };
})();
