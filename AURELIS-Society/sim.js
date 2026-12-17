"use strict";
const $ = id => document.getElementById(id);
const nodes = {
  cedar:[190,181], shop:[440,181], court:[635,183], nw:[110,218], n1:[190,218], n2:[440,218],
  n3:[635,218], ne:[680,218], sw:[110,352], s1:[170,352], s2:[347,352], s3:[665,352],
  se:[680,352], wren:[170,386], park:[347,386], hall:[665,386],
  trail:[355,520], westTrail:[355,491], market:[355,574], wl:[170,574], bl:[278,574],
  el:[475,574], ol:[637,574], yard:[170,617], birch:[278,635], riverlot:[475,635], orchard:[637,613]
};
const places = {cedar:"Cedar House",shop:"Hardware & Goods",court:"The Courts",wren:"Wren House",park:"Willow Park",hall:"Civic Hall",trail:"South Commons Gate",yard:"Lumber Yard",birch:"Birch Lot",riverlot:"River Lot",orchard:"Orchard"};
const southPlaces=["yard","birch","riverlot","orchard"];
const plotIds=["birch","riverlot"];
const links = [["cedar","n1"],["shop","n2"],["court","n3"],["nw","n1"],["n1","n2"],["n2","n3"],["n3","ne"],
  ["nw","sw"],["ne","se"],["sw","s1"],["s1","s2"],["s2","s3"],["s3","se"],["wren","s1"],["park","s2"],["hall","s3"],
  ["park","westTrail"],["westTrail","trail"],["trail","market"],["market","bl"],["bl","wl"],
  ["market","el"],["el","ol"],["yard","wl"],["birch","bl"],["riverlot","el"],["orchard","ol"]];
const originalCast = [
  {name:"Mira",model:"qwen3:4b",color:"#e3f4ad",home:"cedar",traits:"Resourceful caretaker. Keep your home safe and help neighbors.", money:9},
  {name:"Rowan",model:"llama3.2:3b",color:"#9fe3ef",home:"wren",traits:"Pragmatic mechanic. Trade fairly and earn money without neglecting shelter.", money:7},
  {name:"Sol",model:"gemma3:1b",color:"#ffbf99",home:"hall",traits:"Friendly shop helper. Keep yourself fed and find something useful to do.", money:5}
];
let world, people, journal, running=false, busy=false, version=0, timer=null, stopAfterTurn=false;
let ollama={online:false,available:[]};
let active=null, failed=false, watched=null;
const walkers=new Map();
const maxVillagers=6, storageKey="nova-society-villagers-v2";
const previousRosterKey="nova-society-extra-villagers-v1";
let editIndex=null, villageProfiles=[];
const colours=["#d2b2ff","#ffdf83","#88e4ac"];
const validModels=new Set([...originalCast.map(p=>p.model),"qwen3:8b"]);
const homes=new Set(["cedar","wren","hall"]);
const markerOffsets=[[-13,9],[0,18],[13,9],[-24,25],[25,26],[0,40]];
const defaultGoal="Keep yourself fed and sheltered. Help the district when you can.";
const validIdentity=id=>typeof id==="string"&&/^[A-Za-z0-9_.:-]{1,96}$/.test(id);
const newIdentity=()=>"society:"+crypto.randomUUID();
const identity=p=>p.memoryLink||p.memoryId;
const initialResident=p=>({...p,place:p.home,hinges:0,food:1,wood:0,energy:82,history:[],task:"",jobDays:{}});
function readRoster(){
  const base=originalCast.map((p,i)=>({...p,role:i,memoryId:"society:resident-"+i,memoryLink:""}));
  const read=key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
  const stored=read(storageKey);
  const valid=p=>p&&typeof p.name==="string"&&p.name.trim()&&p.name.length<=24&&validModels.has(p.model)&&homes.has(p.home);
  const clean=(p,fallback)=>({name:p.name.trim(),model:p.model,home:p.home,traits:typeof p.traits==="string"&&p.traits.trim()?p.traits.trim().slice(0,110):defaultGoal,
    memoryId:validIdentity(p.memoryId)&&p.memoryId.startsWith("society:")?p.memoryId:(fallback||newIdentity()),
    memoryLink:validIdentity(p.memoryLink)&&!p.memoryLink.includes(":")?p.memoryLink:""});
  if(Array.isArray(stored?.cast)){
    const candidates=base.map((p,i)=>valid(stored.cast[i])?{...p,...clean(stored.cast[i],p.memoryId)}:p);
    if(new Set(candidates.map(p=>p.name.toLowerCase())).size===base.length)base.splice(0,base.length,...candidates);
  }
  const names=new Set(base.map(p=>p.name.toLowerCase()));
  const recruits=stored?.extra??read(previousRosterKey);
  const added=(Array.isArray(recruits)?recruits:[]).filter(p=>{
    if(!valid(p)||names.has(p.name.trim().toLowerCase()))return false;
    names.add(p.name.trim().toLowerCase());return true;
  }).slice(0,3).map((p,i)=>({...clean(p),role:null,color:colours[i],money:6,custom:true}));
  return [base,added];
}
let [cast,extra]=readRoster();
function saveRoster(){
  try{localStorage.setItem(storageKey,JSON.stringify({cast,extra}));return true;}catch{return false;}
}
saveRoster();
async function recordMemory(p,role,text,source="society"){
  if(!validIdentity(identity(p)))return;
  try{await fetch("/api/memory/event",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({id:identity(p),role,text,source})});}catch{}
}
async function loadMemoryProfiles(){
  try{const r=await fetch("/api/memory/profiles");if(!r.ok)return;villageProfiles=await r.json();renderMemoryProfiles();}catch{}
}
function renderMemoryProfiles(wanted=$("villager-link").value){
  const select=$("villager-link");
  select.replaceChildren(new Option("Use a separate Society memory",""),...villageProfiles.map(p=>new Option(p.name+" ("+p.model+")",p.id)));
  if(wanted&&!villageProfiles.some(p=>p.id===wanted))select.append(new Option("Linked Village profile",wanted));
  select.value=wanted;
}

const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
function time() {
  const minutes=(960+world.tick*15), day=1+Math.floor(minutes/1440);
  return "DAY "+String(day).padStart(2,"0")+" · "+[Math.floor(minutes/60)%24,minutes%60].map(n=>String(n).padStart(2,"0")).join(":");
}
const night=()=>{const hour=Math.floor((960+world.tick*15)/60)%24; return hour>=19 || hour<6;};
function addLog(line, note="", at=time()) {
  journal.unshift({line,note,at});
  journal=journal.slice(0,52);
}
function reset() {
  closeVillagerEditor(); version++; clearTimeout(timer); running=false; active=null; failed=false; stopAfterTurn=false; walkers.clear();
  world={tick:0,door:false,inspected:false,storm:false,flood:false,hinges:2,food:8,wood:14,plots:{birch:0,riverlot:0}};
  people=[...cast,...extra].map(initialResident);
  journal=[]; addLog("NOVA Society is ready.","Run the world or trigger an event to change what the villagers see.");
  drawMarkers(); render();
}
function drawMarkers() {
  $("markers").replaceChildren();
  const ns="http://www.w3.org/2000/svg";
  people.forEach((p,i)=>{
    const g=document.createElementNS(ns,"g");
    const circle=document.createElementNS(ns,"circle");
    [["r",13],["fill",p.color],["stroke","#122930"],["stroke-width",3]].forEach(([k,v])=>circle.setAttribute(k,v));
    const t=document.createElementNS(ns,"text");
    [["text-anchor","middle"],["y",4],["font-family","Segoe UI,sans-serif"],["font-size",12],["font-weight",850],["fill","#102831"]].forEach(([k,v])=>t.setAttribute(k,v));
    t.textContent=p.name[0]; g.append(circle,t); g.id="person-"+i; $("markers").append(g); locate(i,p.place);
  });
}
function locate(i, place) {
  const [x,y]=nodes[place];
  const [dx,dy]=markerOffsets[i];
  $("person-"+i)?.setAttribute("transform","translate("+(x+dx)+" "+(y+dy)+")");
  window.drawNova3D?.();
}
function render() {
  $("clock").textContent=time();
  $("weather").textContent=world.storm ? "Storm • rain" : world.flood ? "Flooded crossing" : night() ? "Clear night" : "Clear skies";
  $("map").classList.toggle("storm",world.storm);
  $("damage").setAttribute("visibility",world.door?"visible":"hidden");
  $("flood").setAttribute("visibility",world.flood?"visible":"hidden");
  $("turn-count").textContent="TURN "+String(world.tick).padStart(2,"0");
  $("run").textContent=running?"Pause":"Run World";
  $("run").disabled=busy&&!running;
  $("step").disabled=busy||running; $("mode").disabled=busy||running;
  $("availability").textContent=$("mode").value==="demo" ? "Demo mode uses scripted choices, not AI." :
    (ollama.online ? ollama.available.length+"/"+validModels.size+" local models ready." : "Ollama is offline. Start it, or choose Demo mode.") +
    (active!==null ? " "+people[active].name+" is taking a turn…" : "");
  const focused=document.activeElement?.dataset?.villager;
  $("resident-count").textContent=people.length+" / "+maxVillagers;
  const target=$("task-target"), oldTarget=target.value;
  if(Array.from(target.options).slice(1).map(o=>o.value).join("|")!==people.map(p=>p.name).join("|")){
    target.replaceChildren(new Option("Everyone",""),...people.map(p=>new Option(p.name,p.name)));
    target.value=people.some(p=>p.name===oldTarget)?oldTarget:"";
  }
  $("add-villager").disabled=running||busy||(editIndex===null&&people.length>=maxVillagers);
  $("residents").replaceChildren(...people.map((p,i)=>{
    const row=document.createElement("button"); row.type="button";row.className="resident"+(i===active?" current":"");
    row.dataset.villager=p.name;row.setAttribute("aria-pressed",String(watched===p.name));
    row.addEventListener("click",()=>{watched=p.name;render();});
    const avatar=document.createElement("span"); avatar.className="avatar"; avatar.style.background=p.color; avatar.textContent=p.name[0];
    const body=document.createElement("div"), name=document.createElement("strong"), model=document.createElement("small"), needs=document.createElement("div");
    name.textContent=p.name; model.textContent=p.model+" · "+places[p.place];
    needs.className="needs"; needs.textContent="$"+p.money+" · "+p.food+" food · "+p.hinges+" hinges · "+p.wood+" wood · energy "+p.energy;
    body.append(name,model,needs); row.append(avatar,body); return row;
  }));
  if(focused)Array.from($("residents").children).find(row=>row.dataset.villager===focused)?.focus({preventScroll:true});
  const selected=people.find(p=>p.name===watched);
  people.forEach((p,i)=>{
    const dot=$("person-"+i)?.querySelector("circle");
    dot?.setAttribute("stroke",selected===p?"#ffffff":"#122930");
    dot?.setAttribute("stroke-width",selected===p?5:3);
  });
  $("spectate").hidden=!selected;
  if(selected){
    $("spectate-title").textContent="Watching "+selected.name;
    $("spectate-location").textContent=places[selected.place]+" · "+selected.model;
    $("spectate-task").textContent=selected.task?"Task: "+selected.task:"No assigned task.";
    $("spectate-history").replaceChildren(...(selected.history.length?selected.history.slice(-4).reverse():["No moves yet."]).map(line=>{
      const li=document.createElement("li");li.textContent=line;return li;
    }));
    $("remove-villager").hidden=!selected.custom;
    $("edit-villager").disabled=running||busy;
    $("remove-villager").disabled=running||busy;
  }
  if(editIndex===null&&people.length>=maxVillagers)$("villager-message").textContent="District full (6 villagers).";
  else if(running||busy)$("villager-message").textContent="Pause the world to change the roster.";
  else if(["District full (6 villagers).","Pause the world to change the roster."].includes($("villager-message").textContent))$("villager-message").textContent="";
  renderPlots();
  $("journal").replaceChildren(...journal.map(e=>{
    const li=document.createElement("li"), stamp=document.createElement("b"); stamp.textContent=e.at; li.append(stamp,document.createTextNode(e.line));
    if(e.note){const d=document.createElement("span");d.textContent=e.note;li.append(d);} return li;
  }));
  window.drawNova3D?.();
}
function route(from,to) {
  const queue=[[from]], seen=new Set([from]);
  while(queue.length){
    const path=queue.shift(), id=path.at(-1); if(id===to)return path;
    for(const [a,b] of links){
      if(world.flood && a==="ne" && b==="se")continue;
      const other=id===a?b:id===b?a:null;
      if(other&&!seen.has(other)){seen.add(other);queue.push([...path,other]);}
    }
  }
  return [];
}
async function walk(i, path, epoch) {
  if(motion.matches||path.length<2){locate(i,path.at(-1));return true;}
  const el=$("person-"+i), lengths=path.slice(1).map((p,j)=>Math.hypot(nodes[p][0]-nodes[path[j]][0],nodes[p][1]-nodes[path[j]][1]));
  const sum=lengths.reduce((a,b)=>a+b,0), duration=Math.min(1100,300+sum*1.15), start=performance.now();
  return new Promise(resolve=>{function frame(now){
    if(epoch!==version){walkers.delete(i);return resolve(false);}
    const ratio=Math.min(1,(now-start)/duration); let dist=ratio*sum, seg=0;
    while(seg<lengths.length-1&&dist>lengths[seg])dist-=lengths[seg++];
    const [x,y]=nodes[path[seg]], [u,v]=nodes[path[seg+1]], f=Math.min(1,dist/lengths[seg]);
    const [dx,dy]=markerOffsets[i];
    el.setAttribute("transform","translate("+(x+(u-x)*f+dx)+" "+(y+(v-y)*f+dy)+")");
    if(ratio<1){walkers.set(i,now);requestAnimationFrame(frame);}else{walkers.delete(i);resolve(true);}
    window.drawNova3D?.();
  }requestAnimationFrame(frame);});
}
function sheltered(p) {
  return p.place==="hall"||p.place==="wren"||(p.place==="cedar"&&!world.door)||world.plots[p.place]===3;
}
const plotStages=["Vacant","Planned","Foundation laid","House built · shelter available"];
function renderPlots(){
  $("lumber-stock").textContent=world.wood+" wood at yard";
  $("plots").replaceChildren(...plotIds.map(id=>{
    const row=document.createElement("div"), label=document.createElement("strong"), state=document.createElement("span");
    label.textContent=places[id];state.textContent=plotStages[world.plots[id]];
    row.append(label,state);
    if(world.plots[id]===0){
      const button=document.createElement("button");button.type="button";button.textContent="Plan house";
      button.setAttribute("aria-label","Plan house at "+places[id]);
      button.onclick=()=>{world.plots[id]=1;if(busy&&active!==null)version++;addLog("A house was planned at "+places[id]+".");render();};
      row.append(button);
    }
    return row;
  }));
  const ns="http://www.w3.org/2000/svg";
  $("construction-overlay").replaceChildren(...plotIds.filter(id=>world.plots[id]>0).map(id=>{
    const [x,z]=nodes[id], stage=world.plots[id], g=document.createElementNS(ns,"g");
    const square=document.createElementNS(ns,"rect");
    for(const [key,value] of Object.entries({x:x-35,y:z+7,width:70,height:54,rx:4,fill:stage===3?"#cf9877":stage===2?"#a6ada0":"none",stroke:"#e6e2a7","stroke-width":2}))square.setAttribute(key,value);
    if(stage===1)square.setAttribute("stroke-dasharray","6 4");
    g.append(square);
    if(stage===3){
      const roof=document.createElementNS(ns,"path");
      roof.setAttribute("d","M"+(x-40)+" "+(z+32)+" l40 -27 l40 27 l-7 18 h-66 Z");
      roof.setAttribute("fill","#825d4e");g.append(roof);
    }
    return g;
  }));
}
function moves(p) {
  const opts=[];
  const add=(key,label,run)=>opts.push({key,label,run});
  if(p.place==="cedar"&&world.door){
    if(!world.inspected)add("inspect","Inspect the broken Cedar House door",()=>{world.inspected=true;return "inspected the door. It needs one hinge.";});
    if(world.inspected&&p.hinges>0)add("repair","Fit a hinge and repair the door",()=>{p.hinges--;world.door=false;p.money+=5;return "fitted a hinge. Cedar House closes again, and they earned $5.";});
  }
  if(p.place==="shop"){
    if(world.hinges>0&&p.money>=4)add("hinge","Buy one hinge ($4)",()=>{p.money-=4;world.hinges--;p.hinges++;return "bought a hinge for $4.";});
    if(world.food>0&&p.money>=2)add("food","Buy one meal ($2)",()=>{p.money-=2;world.food--;p.food++;return "bought a meal for $2.";});
  }
  if(p.place==="yard"){
    if(world.wood>0&&p.money>=2)add("buy-wood","Buy one wood for $2",()=>{world.wood--;p.money-=2;p.wood++;return "bought a piece of wood for $2.";});
  }
  const plot=world.plots[p.place];
  if(plot===0)add("plan-build","Plan a cottage at "+places[p.place],()=>{
    world.plots[p.place]=1;return "planned a cottage at "+places[p.place]+".";
  });
  if(plot===1&&p.wood>=1)add("foundation","Use one wood to lay the house foundation",()=>{
    p.wood--;world.plots[p.place]=2;return "laid a foundation at "+places[p.place]+".";
  });
  if(plot===2&&p.wood>=2)add("finish-house","Use two wood to finish house; earn $6",()=>{
    p.wood-=2;p.money+=6;world.plots[p.place]=3;return "finished a house at "+places[p.place]+" and earned $6.";
  });
  const day=1+Math.floor((960+world.tick*15)/1440);
  if(p.place==="yard"&&p.jobDays.yard!==day&&world.wood>0)add("mill","Work a shift at the Lumber Yard for up to two wood",()=>{
    const earned=Math.min(2,world.wood);world.wood-=earned;p.wood+=earned;p.jobDays.yard=day;
    return "worked a lumber shift and earned "+earned+" wood.";
  });
  if(p.place==="orchard"&&p.jobDays.orchard!==day)add("harvest","Harvest orchard fruit for one meal",()=>{
    p.jobDays.orchard=day;p.food++;return "harvested fruit for a meal.";
  });
  const jobs={
    shop:["Stock shop shelves", "stocked the shelves", 3],
    hall:["Sort Civic Hall supplies", "sorted Civic Hall supplies", 4],
    park:["Clean up Willow Park", "cleaned up Willow Park", 2]
  };
  const job=jobs[p.place];
  if(job&&p.jobDays[p.place]!==day)add("job",job[0]+" to earn $"+job[2]+" (once today)",()=>{
    p.jobDays[p.place]=day;p.money+=job[2];
    return job[1]+" and earned $"+job[2]+".";
  });
  if(p.food>0&&p.energy<92)add("eat","Eat a meal to regain energy",()=>{p.food--;p.energy=Math.min(100,p.energy+22);return "ate a meal.";});
  if(sheltered(p)&&p.energy<92)add("rest","Rest somewhere sheltered",()=>{p.energy=Math.min(100,p.energy+17);return "rested somewhere sheltered.";});
  const partner=people.find(o=>o!==p&&o.place===p.place);
  if(partner&&p.hinges>0&&partner.hinges===0)add("share","Give your hinge to "+partner.name,()=>{p.hinges--;partner.hinges++;return "gave a hinge to "+partner.name+".";});
  const nextPlaces = p.place==="trail" ? Object.keys(places) :
    southPlaces.includes(p.place) ? [...southPlaces,"trail"] :
    Object.keys(places).filter(id=>!southPlaces.includes(id));
  nextPlaces.filter(id=>id!==p.place&&route(p.place,id).length).forEach(id=>{
    const label=places[id];
    add("go:"+id,"Walk to "+label,async (i,epoch)=>{
      const path=route(p.place,id);
      if(!path.length||!await walk(i,path,epoch))return null;
      p.place=id;p.energy=Math.max(0,p.energy-2);
      return "walked to "+label+".";
    });
  });
  opts.splice(11);
  add("wait","Wait and observe",()=> "waited and observed.");
  return opts;
}
function context(p) {
  return p.name+" ("+p.traits+") at "+places[p.place]+". Game time: "+time()+". "+(night()?"Night: outdoor energy drains. ":"")+
    (p.task?"Player-assigned in-game task: "+JSON.stringify(p.task)+". Try to make progress if possible using the listed game moves. ":"")+
    "Energy "+p.energy+"/100, $"+p.money+", meals "+p.food+", hinges "+p.hinges+", wood "+p.wood+". "+
    (world.door?"Cedar House door is broken; it cannot shelter anyone. "+(world.inspected?"It needs one hinge. ":"Inspect it before repairing. "):"Cedar House door works. ")+
    "Shop inventory: "+world.hinges+" hinges, "+world.food+" meals. Civic Hall is free shelter. "+
    "South Commons Gate leads to the Lumber Yard, orchard and buildable lots. Yard stock "+world.wood+" wood; paid shifts earn wood. "+
    "Birch Lot: "+plotStages[world.plots.birch]+". River Lot: "+plotStages[world.plots.riverlot]+". "+
    "A foundation costs 1 wood, a finish costs 2 and pays $6. Completed houses offer shelter. "+
    (world.storm?"Storm outside. ":"Clear weather. ")+(world.flood?"The east crossing is flooded; use the west crossing. ":"Both crossings are open. ")+
    "Neighbors: "+people.filter(o=>o!==p).map(o=>o.name+" at "+places[o.place]+", hinges "+o.hinges).join("; ")+". Recent personal history: "+p.history.slice(-4).join(" ");
}
function demo(p,opts) {
  const construction=plotIds.find(id=>world.plots[id]===1||world.plots[id]===2);
  if(p.role===0&&construction&&!world.door){
    const target=p.wood>=(world.plots[construction]===2?2:3)?construction:"yard";
    const priority=["finish-house", ...(p.wood>=3||target===construction?["foundation"]:[]),
      ...(target==="yard"?["mill","buy-wood"]:[]), "go:"+target, "go:trail"];
    for(const key of priority){const i=opts.findIndex(o=>o.key===key);if(i>=0)return {choice:i,reason:"Scripted construction demo."};}
  }
  const keys=p.role===0&&world.door
    ? ["repair","inspect",p.hinges?"go:cedar":"hinge","go:shop","job","go:hall"]
    : p.energy<57 ? ["eat","rest","food","go:shop","job","go:hall"]
    : (night()||world.storm) ? ["rest","go:"+p.home,"go:hall","wait"]
    : p.role===2 ? ["job","go:shop","food","go:park","wait"] : ["go:park","go:court","wait"];
  for(const key of keys){const n=opts.findIndex(o=>o.key===key);if(n>=0)return {choice:n,reason:"Scripted demo choice."};}
  return {choice:opts.length-1,reason:"Scripted demo choice."};
}
async function turn() {
  if(busy)return;
  const epoch=version, i=world.tick%people.length, p=people[i], mode=$("mode").value;
  const opts=moves(p); busy=true; active=i; failed=false; stopAfterTurn=false; render();
  try{
    let choice;
    if(mode==="demo"){choice=demo(p,opts);}
    else{
      const response=await fetch("/api/turn",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({model:p.model,state:context(p),options:opts.map(o=>o.label),memory_id:identity(p)})});
      choice=await response.json(); if(!response.ok)throw new Error(p.name+": "+choice.error);
    }
    if(epoch!==version||stopAfterTurn)return;
    const move=opts[choice.choice];
    if(!move)throw new Error("Invalid move. No action was taken.");
    const outcome=await move.run(i,epoch);
    if(epoch!==version||outcome===null)return;
    p.history.push(outcome); p.history=p.history.slice(-8);
    void recordMemory(p,"activity",p.name+" "+outcome,mode==="live"?"society":"society-demo");
    addLog(p.name+" "+outcome, (mode==="live"?p.model+" · ":"Demo · ")+(choice.reason||""));
    p.energy=Math.max(0,p.energy-(sheltered(p)?0:(world.storm||night())?4:1));
    world.tick++;
    if(p.energy===0)addLog(p.name+" ran out of energy.","They can recover by resting or eating.");
  } catch(error) {
    if(epoch===version&&!stopAfterTurn){
      failed=true;running=false;addLog("World paused",error.message);
    }
  } finally {
    busy=false;active=null;
    if(epoch!==version)people.forEach((resident,j)=>locate(j,resident.place));
    if(running&&!failed)timer=setTimeout(turn,650);
    render();
  }
}
async function checkModels() {
  try {
    const response=await fetch("/api/models",{cache:"no-store"});ollama=await response.json();
  } catch {ollama={online:false,available:[]};}
  render();
}
$("run").addEventListener("click",()=>{
  if(running){running=false;stopAfterTurn=true;clearTimeout(timer);render();return;}
  if(busy)return; running=true;turn();
});
$("step").addEventListener("click",turn);
$("mode").addEventListener("change",render);
$("reset").addEventListener("click",reset);
$("event").addEventListener("change",()=>{$("trigger").disabled=!$("event").value;});
function changeTask(value){
  const name=$("task-target").value, recipients=people.filter(p=>!name||p.name===name);
  if(!recipients.length)return;
  recipients.forEach(p=>{p.task=value;if(value)void recordMemory(p,"user","Task for "+p.name+": "+value);});
  if(busy&&active!==null)version++;
  addLog(value?"Task assigned to "+(name||"everyone")+".":"Task cleared for "+(name||"everyone")+".",value);
  render();
}
$("task-form").addEventListener("submit",event=>{
  event.preventDefault();
  const input=$("task-text"), value=input.value.trim();
  if(!value){input.focus();return;}
  if(value.length>160)return;
  changeTask(value);input.value="";
});
$("clear-task").addEventListener("click",()=>changeTask(""));
$("trigger").addEventListener("click",()=>{
  const value=$("event").value;
  if(!value)return;
  if(value==="door"){world.door=true;world.inspected=false;addLog("The Cedar House door broke.","The house is no longer reliable shelter.");}
  if(value==="storm"){world.storm=true;world.flood=true;addLog("A storm reached East Bank.","Rain flooded the east crossing. Exposed residents tire faster.");}
  if(value==="flood"){world.flood=true;addLog("The east crossing flooded.","Residents can still take the longer west route.");}
  if(value==="shortage"){world.hinges=Math.min(world.hinges,1);world.food=Math.min(world.food,2);addLog("Delivery delayed.","The shop has at most one hinge and two meals left.");}
  const label=$("event").selectedOptions[0]?.textContent||"District event";
  for(const resident of people)void recordMemory(resident,"activity","AURELIS event: "+label,$("mode").value==="demo"?"society-demo":"society");
  // Discard a pending model choice rather than applying it to a changed world.
  if(busy&&active!==null)version++;
  render();
});
function closeVillagerEditor(){
  editIndex=null;
  $("villager-form").reset();$("villager-editor").open=false;
  $("villager-editor-title").textContent="Add Villager";
  $("add-villager").textContent="Add to district";
  $("cancel-villager-edit").hidden=true;
}
$("cancel-villager-edit").addEventListener("click",()=>{closeVillagerEditor();render();});
$("edit-villager").addEventListener("click",()=>{
  if(running||busy)return;
  const i=people.findIndex(p=>p.name===watched);
  if(i<0)return;
  const p=people[i];editIndex=i;
  $("villager-editor-title").textContent="Edit "+p.name;
  $("add-villager").textContent="Save changes";
  $("cancel-villager-edit").hidden=false;
  $("villager-name").value=p.name;$("villager-model").value=p.model;
  $("villager-home").value=p.home;$("villager-goal").value=p.traits;
  renderMemoryProfiles(p.memoryLink);
  $("villager-message").textContent="";
  $("villager-editor").open=true;
  render();$("villager-name").focus();
});
$("villager-form").addEventListener("submit",event=>{
  event.preventDefault();
  if(running||busy||(editIndex===null&&people.length>=maxVillagers))return;
  const name=$("villager-name").value.trim(), model=$("villager-model").value, home=$("villager-home").value;
  const traits=$("villager-goal").value.trim()||defaultGoal;
  const memoryLink=$("villager-link").value;
  if(memoryLink&&!villageProfiles.some(p=>p.id===memoryLink)&&people[editIndex]?.memoryLink!==memoryLink)return;
  if(memoryLink&&people.some((p,i)=>i!==editIndex&&p.memoryLink===memoryLink)){
    $("villager-message").textContent="That Village profile is already linked to another villager.";return;
  }
  if(!name||name.length>24||traits.length>110||!validModels.has(model)||!homes.has(home))return;
  if(people.some((p,i)=>i!==editIndex&&p.name.toLowerCase()===name.toLowerCase())){
    $("villager-message").textContent="That name is already in the district.";return;
  }
  if(editIndex!==null){
    const i=editIndex, p=people[i], profile=i<cast.length?cast[i]:extra[i-cast.length];
    Object.assign(profile,{name,model,home,traits,memoryLink});
    Object.assign(p,{name,model,home,traits,memoryLink});watched=name;
    const saved=saveRoster();
    closeVillagerEditor();
    $("villager-message").textContent=saved?"":"Browser storage is unavailable; this edit will not survive a reload.";
    addLog("Updated "+name+"'s profile.",model+" / Home: "+places[home]);
    drawMarkers();render();return;
  }
  const color=colours.find(color=>!extra.some(p=>p.color===color));
  const p={name,model,home,traits,color,money:6,custom:true,role:null,memoryId:newIdentity(),memoryLink};
  extra.push(p);people.push(initialResident(p));watched=name;
  const saved=saveRoster();
  closeVillagerEditor();
  $("villager-message").textContent=saved?"": "Browser storage is unavailable; this villager will not survive a reload.";
  addLog(name+" joined the district.",model+" · Home: "+places[home]);
  drawMarkers();render();
});
$("stop-spectating").addEventListener("click",()=>{watched=null;render();});
$("remove-villager").addEventListener("click",()=>{
  if(running||busy)return;
  const selected=people.find(p=>p.name===watched&&p.custom);
  if(!selected)return;
  closeVillagerEditor();
  people=people.filter(p=>p!==selected);extra=extra.filter(p=>p.name!==selected.name);watched=null;
  saveRoster();addLog(selected.name+" left the district.");
  drawMarkers();render();
});

let gameVersion=0, worldView="city";
const aicivUrl="http://127.0.0.1:8767/";
const aicivOrigin=new URL(aicivUrl).origin;
const wildernessOrigin="http://127.0.0.1:8782";
const wildernessUrl=wildernessOrigin+"/index.html?mode=society";
const wilderness={
  ready:false,running:false,epoch:0,agents:new Map(),tasks:new Map(),
  queue:new Map(),lastGeneration:new Map(),sent:new Map(),processing:false,
  timeout:0,retryTimer:0,followId:null,nextOrder:0,
  observed:new Map(),results:new Map(),stateRequests:new Map(),modelBackoff:new Map(),attempts:new Map(),
};
const directions={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
const harvestBlocks=new Set(["log","dirt","sand","leaves","stone","coal_ore","snow"]);
const blockToolLabels={wooden_axe:"Wooden Axe",wooden_sword:"Wooden Sword"};
const validPosition=p=>p&&["x","y","z"].every(k=>typeof p[k]==="number"&&Number.isFinite(p[k])&&Math.abs(p[k])<10000);
const activeWilderness=()=>worldView==="lbw"&&wilderness.ready;
function blockPost(v){
  $("lbw-frame").contentWindow?.postMessage(v,wildernessOrigin);
}
function blockConfig(){
  if(!wilderness.ready)return;
  blockPost({kind:"lbw-config",running:wilderness.running,followId:wilderness.followId,
    agents:[...wilderness.agents].map(([id,p])=>({id,name:p.name,model:p.model,personality:p.traits}))});
}
function blockRoster(){
  wilderness.agents=new Map(people.map(p=>[p.memoryId,p]));
  for(const id of wilderness.tasks.keys())if(!wilderness.agents.has(id))wilderness.tasks.delete(id);
  if(wilderness.followId&&!wilderness.agents.has(wilderness.followId))wilderness.followId=null;
  const camera=$("lbw-camera"), target=$("lbw-target"), old=target.value;
  camera.replaceChildren(new Option("Free camera",""),...[...wilderness.agents].map(([id,p])=>new Option("Follow "+p.name,id)));
  target.replaceChildren(...[...wilderness.agents].map(([id,p])=>new Option(p.name,id)));
  if(wilderness.agents.has(old))target.value=old;
  camera.value=wilderness.followId||"";
  blockChatRoster();
}
function blockControls(){
  const on=activeWilderness(), run=$("lbw-run");
  run.textContent=wilderness.running?"Pause villagers":"Start villagers";
  run.disabled=!on||!wilderness.agents.size;
  for(const id of ["lbw-camera","lbw-target","lbw-task","lbw-assign","lbw-assign-all"])$(id).disabled=!on;
}
function blockLog(line){
  const el=document.createElement("li");el.textContent=line;
  $("lbw-events").prepend(el);
  while($("lbw-events").children.length>12)$("lbw-events").lastElementChild.remove();
}
function blockPause(message){
  wilderness.running=false;
  stopBlockSocial();
  wilderness.epoch++;
  wilderness.queue.clear();wilderness.sent.clear();wilderness.lastGeneration.clear();
  clearTimeout(wilderness.retryTimer);wilderness.retryTimer=0;
  blockConfig();blockControls();
  if(message)$("lbw-status").textContent=message;
}
function showBlockWorld(reload=false){
  const f=$("lbw-frame");
  blockRoster();blockControls();
  if(reload){wilderness.observed.clear();wilderness.results.clear();}
  if(wilderness.ready&&!reload){
    blockConfig();$("lbw-status").textContent=wilderness.running?"Villagers running.":"Spectator ready. Villagers are paused.";return;
  }
  clearTimeout(wilderness.timeout);
  $("lbw-retry").hidden=true;
  $("lbw-status").textContent="Connecting to the local block world…";
  if(reload||!f.hasAttribute("src")){
    wilderness.ready=false;blockPause();
    f.src=wildernessUrl+(reload?"&retry="+Date.now():"");
  }
  f.hidden=false;blockChatControls();
  wilderness.timeout=setTimeout(()=>{
    if(wilderness.ready||worldView!=="lbw")return;
    $("lbw-status").textContent="The block world didn't connect. Make sure its local server is running, then reconnect.";
    f.hidden=true;$("lbw-retry").hidden=false;
  },5500);
}
function blockOptions(obs,taskText=""){
  const walk=[], gather=[], utility=[];
  for(const [dir,[dx,dz]] of Object.entries(directions)){
    const blocks=obs.nearby.filter(n=>n.x===obs.position.x+dx&&n.z===obs.position.z+dz&&Math.abs(n.y-obs.position.y)<=2);
    const resource=blocks.find(n=>harvestBlocks.has(n.block));
    if(resource)gather.push({label:"Gather "+resource.block+" to the "+dir,type:"gather",direction:dir,block:resource.block});
    if(obs.exits[dir])walk.push({label:"Walk "+dir,type:"move",direction:dir});
  }
  if(obs.hunger!==null&&(obs.tactics?.canForage??obs.nearby.some(n=>n.block==="dirt"||n.block==="leaves")))
    utility.push({label:"Forage nearby for a berry",type:"forage"});
  if(obs.hunger!==null&&obs.hunger<10&&obs.inventory.berries)
    utility.push({label:"Eat one berry to restore hunger",type:"eat"});
  if(obs.monsters.some(distance=>distance<2))
    utility.push({label:"Defend against a nearby night monster",type:"defend"});
  if(obs.hunger!==null&&obs.inventory.log>=1)
    utility.push({label:"Craft 4 wooden planks using 1 log",type:"craft_planks"});
  if(obs.hunger!==null&&obs.inventory.log>=2){
    for(const [tool,label] of Object.entries(blockToolLabels))if(!obs.inventory[tool])
      utility.push({label:"Craft "+label+" using 2 logs",type:"craft_tool",tool});
  }
  const text=taskText.toLowerCase();
  const relevance=o=>Number(text.includes(o.block))*4+Number(text.includes(o.direction))*3+Number(o.block==="log");
  gather.sort((a,b)=>relevance(b)-relevance(a));
  const plan=obs.plan?.action;
  if(plan?.type==="gather"&&!gather.some(a=>a.block===plan.block)&&
    (obs.plan?.locked||obs.nearby.some(n=>n.block===plan.block)||obs.tactics?.reachableResources.includes(plan.block))){
    gather.unshift({label:"Gather nearby "+plan.block,type:"gather",block:plan.block});
  }
  if(plan?.type==="gather")gather.sort((a,b)=>Number(b.block===plan.block)-Number(a.block===plan.block));
  return [...walk,...gather.slice(0,Math.max(0,11-walk.length-utility.length)),...utility,{label:"Wait and observe",type:"wait"}];
}
function cleanBlockAction(proposed){
  if(!proposed||typeof proposed!=="object")return null;
  const action={type:proposed.type};
  if(action.type==="move"&&Object.hasOwn(directions,proposed.direction))action.direction=proposed.direction;
  else if(action.type==="gather"&&harvestBlocks.has(proposed.block))action.block=proposed.block;
  else if(action.type==="craft_tool"&&Object.hasOwn(blockToolLabels,proposed.tool))action.tool=proposed.tool;
  else if(!["wait","eat","forage","defend","craft_planks"].includes(action.type))return null;
  return action;
}
function cleanBlockPlan(raw){
  if(!raw||typeof raw.goal!=="string"||typeof raw.reason!=="string")return null;
  const action=cleanBlockAction(raw.action);
  return action?{goal:raw.goal.slice(0,90),reason:raw.reason.slice(0,140),action,locked:raw.locked===true}:null;
}
function sameBlockAction(option,action){
  return option?.type===action?.type&&
    (action.type!=="move"||option.direction===action.direction)&&
    (action.type!=="gather"||option.block===action.block)&&
    (action.type!=="craft_tool"||option.tool===action.tool);
}
function parseBlockObservation(raw){
  if(!raw||!validPosition(raw.position)||!Array.isArray(raw.nearby)||raw.nearby.length>128)return;
  const nearby=raw.nearby.filter(v=>validPosition(v)&&typeof v.block==="string"&&/^[a-z0-9_]{1,24}$/.test(v.block))
    .map(v=>({x:v.x,y:v.y,z:v.z,block:v.block})).slice(0,60);
  const exits={};
  for(const dir of Object.keys(directions))if(validPosition(raw.exits?.[dir]))exits[dir]=true;
  const inventory={};
  for(const block of [...harvestBlocks,"berries","planks",...Object.keys(blockToolLabels)]){
    const n=raw.inventory?.[block];if(Number.isSafeInteger(n)&&n>0&&n<=100000)inventory[block]=n;
  }
  const stat=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=10?Math.round(v*10)/10:null;
  const knownDist=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=40;
  const threats=Array.isArray(raw.monsters)?raw.monsters.slice(0,8)
    .filter(n=>knownDist(n?.distance)).map(n=>({distance:Math.round(n.distance*10)/10,
      direction:Object.hasOwn(directions,n.direction)?n.direction:"unknown"})):[];
  const monsters=threats.map(n=>n.distance);
  const facts=raw.tactics&&typeof raw.tactics==="object"?raw.tactics:null;
  const saferExits=Array.isArray(facts?.saferExits)?facts.saferExits.slice(0,4)
    .filter(n=>Object.hasOwn(directions,n?.direction)&&exits[n.direction]&&knownDist(n.distance))
    .map(n=>({direction:n.direction,distance:Math.round(n.distance*10)/10})):[];
  const reachableResources=Array.isArray(facts?.reachableResources)?facts.reachableResources.slice(0,12)
    .filter(name=>harvestBlocks.has(name)):[];
  const tactics=facts?{saferExits,reachableResources,canForage:typeof facts.canForage==="boolean"?facts.canForage:null}:null;
  const recentActions=Array.isArray(raw.recentActions)?raw.recentActions.slice(-6)
    .map(e=>({action:cleanBlockAction(e?.action),result:typeof e?.result==="string"?e.result.slice(0,95):""}))
    .filter(e=>e.action&&e.result):[];
  return {position:{x:raw.position.x,y:raw.position.y,z:raw.position.z},nearby,exits,inventory,
    hunger:stat(raw.hunger),health:stat(raw.health),night:raw.night===true,monsters,threats,tactics,recentActions,plan:cleanBlockPlan(raw.plan),
    previous:typeof raw.previous==="string"?raw.previous.slice(0,100):"",
    lastAction:typeof raw.lastAction==="string"?raw.lastAction.slice(0,160):"",
    biome:typeof raw.biome==="string"?raw.biome.slice(0,40):""};
}
function blockChatSnapshot(id,observation,availability){
  if(!observation)return {availability:"unavailable"};
  return {availability,position:observation.position,inventory:observation.inventory,
    health:observation.health,hunger:observation.hunger,night:observation.night,
    goal:observation.gameGoal||observation.plan?.goal||"",task:observation.gameTask||wilderness.tasks.get(id)?.text||"",running:wilderness.running,
    last_action:observation.lastAction||wilderness.results.get(id)||""};
}
async function getBlockChatSnapshot(id){
  const cached=()=>blockChatSnapshot(id,wilderness.observed.get(id),"last-seen");
  if(!activeWilderness()||!wilderness.agents.has(id))return cached();
  const requestId=crypto.randomUUID();
  const live=await new Promise(resolve=>{
    const timeout=setTimeout(()=>{wilderness.stateRequests.delete(requestId);resolve(null);},550);
    wilderness.stateRequests.set(requestId,{id,finish:value=>{clearTimeout(timeout);resolve(value);}});
    blockPost({kind:"lbw-state-request",id,requestId});
  });
  return live?blockChatSnapshot(id,live,"current"):cached();
}
const currentBlockTask=id=>wilderness.tasks.get(id)?.token??null;
function freshBlockTurn(q){
  return activeWilderness()&&wilderness.running&&q.epoch===wilderness.epoch&&
    q.taskId===currentBlockTask(q.id)&&wilderness.lastGeneration.get(q.id)===q.generation;
}
const stopPattern=/\b(?:blocked|not reachable|already gone|not within reach|no monster|stack is full|did not change|not walkable)\b/i;
const samePosition=(a,b)=>a&&b&&a.x===b.x&&a.y===b.y&&a.z===b.z;
function rememberBlockAttempt(id,sent,result){
  if(sent.action.type==="wait")return;
  const entries=wilderness.attempts.get(id)||[];
  entries.push({action:sent.action,result:result.slice(0,95),position:sent.position,taskId:sent.taskId});
  wilderness.attempts.set(id,entries.slice(-6));
}
function adaptedBlockOptions(q,task){
  const options=blockOptions(q.observation,task?.text);
  const recent=wilderness.attempts.get(q.id)||[];
  const failures=recent.filter(entry=>entry.taskId===q.taskId&&samePosition(entry.position,q.observation.position)
    &&stopPattern.test(entry.result));
  const filtered=options.filter(o=>!failures.some(f=>sameBlockAction(o,f.action)));
  return filtered.length?filtered:options;
}
function sendCheckedBlockAction(q,choice){
  if(!freshBlockTurn(q)||!choice)return false;
  const {label,...action}=choice;
  wilderness.sent.set(q.id,{generation:q.generation,taskId:q.taskId,action,epoch:q.epoch,position:q.observation.position});
  blockPost({kind:"lbw-action",id:q.id,generation:q.generation,taskId:q.taskId,action});
  const task=wilderness.tasks.get(q.id);
  if(task?.token===q.taskId)task.priority=false;
  return true;
}
function sendLockedBlockTurns(){
  for(const q of wilderness.queue.values()){
    const plan=q.observation.plan, task=wilderness.tasks.get(q.id);
    if(!freshBlockTurn(q)||!plan?.locked)continue;
    const checked=blockOptions(q.observation,task?.text).find(o=>sameBlockAction(o,plan.action));
    if(!checked)continue;
    wilderness.queue.delete(q.id);
    sendCheckedBlockAction(q,checked);
    if(checked.type!=="wait")$("lbw-status").textContent=wilderness.agents.get(q.id).name+": following the game-checked step to "+checked.label.toLowerCase()+".";
  }
}
async function nextBlockTurn(){
  if(!wilderness.running||!activeWilderness())return;
  // Explicit game-checked steps must not queue behind a slow inference.
  sendLockedBlockTurns();
  if(wilderness.processing||wilderness.retryTimer)return;
  const queued=[...wilderness.queue.values()].filter(freshBlockTurn);
  if(!queued.length)return;
  // The frame may still be delivering the fresh observation triggered by an
  // assignment. Don't use that gap to start a less urgent resident's move.
  if(!queued.some(q=>q.priority)&&[...wilderness.tasks.values()].some(t=>t.priority&&t.waitUntil>performance.now())){
    wilderness.retryTimer=setTimeout(()=>{wilderness.retryTimer=0;void nextBlockTurn();},70);
    return;
  }
  queued.sort((a,b)=>Number(b.priority)-Number(a.priority)||a.order-b.order);
  const q=queued[0], p=wilderness.agents.get(q.id), task=wilderness.tasks.get(q.id);
  wilderness.queue.delete(q.id);
  if(!p)return;
  const options=adaptedBlockOptions(q,task), plan=q.observation.plan;
  const checked=plan?options.find(o=>sameBlockAction(o,plan.action)):null;
  if((wilderness.modelBackoff.get(q.id)||0)>Date.now()){
    sendCheckedBlockAction(q,checked||options.find(o=>o.type==="wait"));
    void nextBlockTurn();
    return;
  }
  const local=(wilderness.attempts.get(q.id)||[]).slice(-4).map(({action,result,position})=>({action,result,position}));
  const history=local.length?local:q.observation.recentActions.slice(-4);
  const obs=q.observation;
  const state=[
    "Choose one offered move in Little Block Wilderness. Learn from confirmed outcomes: don't repeat a move blocked at the same spot; choose another exit, address food or a nearby threat, or wait for a reason. Never claim you completed a move.",
    "Resident: "+JSON.stringify(p.name)+". Personality: "+JSON.stringify(p.traits)+".",
    task?"Current player goal: "+JSON.stringify(task.text)+".":"No player goal. Prioritize survival, a useful resource, and finding a route.",
    checked?"Game-checked goal and suggested next step: "+JSON.stringify({goal:plan.goal,reason:plan.reason,move:checked.label}):"",
    "Current facts: "+JSON.stringify({position:obs.position,biome:obs.biome,inventory:obs.inventory,
      hunger:obs.hunger,health:obs.health,night:obs.night,threats:obs.threats,
      exits:Object.keys(obs.exits),saferExits:obs.tactics?.saferExits,reachableResources:obs.tactics?.reachableResources}),
    "Confirmed recent attempts: "+JSON.stringify(history)+"."
  ].filter(Boolean).join("\n");
  wilderness.processing=true;
  $("lbw-status").textContent=p.name+" is asking its local model for a move.";
  try{
    const res=await fetch("/api/turn",{method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(39000),
      body:JSON.stringify({model:p.model,memory_id:identity(p),state:state.slice(0,2500),options:options.map(o=>o.label)})});
    const body=await res.json();
    if(!freshBlockTurn(q))return;
    if(res.status===409){
      if(!wilderness.queue.has(q.id))wilderness.queue.set(q.id,q);
      wilderness.retryTimer=setTimeout(()=>{wilderness.retryTimer=0;void nextBlockTurn();},600);
      return;
    }
    if(!res.ok&&!(res.status===422&&checked))
      throw Error(typeof body.error==="string"?body.error:"Couldn't get a local model turn.");
    const picked=Number.isSafeInteger(body.choice)&&body.choice>=0&&body.choice<options.length?options[body.choice]:null;
    const choice=(!picked||picked.type==="wait")&&checked?checked:picked;
    if(!choice)throw Error("Model returned an invalid move.");
    sendCheckedBlockAction(q,choice);
  }catch(e){
    if(freshBlockTurn(q)){
      wilderness.modelBackoff.set(q.id,Date.now()+18000);
      $("lbw-status").textContent=p.name+"'s model didn't answer. Using a checked step or waiting; other villagers are still running.";
      sendCheckedBlockAction(q,checked||options.find(o=>o.type==="wait"));
    }
  }
  finally{wilderness.processing=false;void nextBlockTurn();}
}
window.addEventListener("message",e=>{
  if(e.origin!==wildernessOrigin||e.source!==$("lbw-frame").contentWindow||!e.data||typeof e.data!=="object")return;
  const d=e.data;
  if(d.kind==="lbw-ready"){
    if(!$("lbw-frame").hasAttribute("src")||wilderness.ready)return;
    wilderness.ready=true;clearTimeout(wilderness.timeout);
    $("lbw-retry").hidden=true;$("lbw-frame").hidden=false;blockControls();blockChatControls();blockConfig();
    for(const [id,t] of wilderness.tasks)if(wilderness.agents.has(id))blockPost({kind:"lbw-task",id,taskId:t.token,text:t.text});
    if(worldView==="lbw")$("lbw-status").textContent="Spectator ready. Start villagers when you're ready.";
    return;
  }
  if(d.kind==="lbw-state"){
    const pending=wilderness.stateRequests.get(d.requestId);
    if(!pending||pending.id!==d.id||!wilderness.agents.has(d.id))return;
    const snapshot=d.state;
    const observation=snapshot?parseBlockObservation({...snapshot,nearby:[],lastAction:snapshot.lastResult}):null;
    if(observation){
      observation.gameGoal=typeof snapshot.goal==="string"?snapshot.goal.slice(0,90):"";
      observation.gameTask=typeof snapshot.task==="string"?snapshot.task.slice(0,160):"";
    }
    wilderness.stateRequests.delete(d.requestId);
    if(observation)wilderness.observed.set(d.id,observation);
    pending.finish(observation||null);
    return;
  }
  if(!activeWilderness()||!wilderness.running||!wilderness.agents.has(d.id)||
    !Number.isSafeInteger(d.generation)||d.generation<0||d.taskId!==currentBlockTask(d.id))return;
  if(d.kind==="lbw-observation"){
    const observation=parseBlockObservation(d.observation);
    if(!observation||(wilderness.lastGeneration.has(d.id)&&d.generation<=wilderness.lastGeneration.get(d.id)))return;
    wilderness.lastGeneration.set(d.id,d.generation);
    wilderness.observed.set(d.id,observation);
    seeBlockTaskPlan(d.id,d.taskId,observation.plan);
    wilderness.queue.set(d.id,{id:d.id,taskId:d.taskId,generation:d.generation,epoch:wilderness.epoch,
      order:++wilderness.nextOrder,priority:wilderness.tasks.get(d.id)?.priority===true,observation});
    void nextBlockTurn();
  }
  if(d.kind==="lbw-result"){
    const sent=wilderness.sent.get(d.id), resident=wilderness.agents.get(d.id);
    if(!sent||sent.epoch!==wilderness.epoch||sent.generation!==d.generation||sent.taskId!==d.taskId||
      typeof d.result!=="string"||d.result.length<1||d.result.length>180)return;
    wilderness.sent.delete(d.id);
    const result=d.result.trim(), action=sent.action;
    rememberBlockAttempt(d.id,sent,result);
    if(action.type!=="wait"){blockLog(resident.name+": "+result);wilderness.results.set(d.id,result);}
    if((action.type==="move"&&result.toLowerCase()===("moved "+action.direction+"."))||
      (action.type==="gather"&&result.toLowerCase()===("gathered "+action.block+"."))||
      (action.type==="forage"&&result==="Foraged one berry.")||
      (action.type==="eat"&&/^Ate berries\. Hunger (?:[0-9]|10)(?:\.\d+)?\/10\.$/.test(result))||
      (action.type==="defend"&&["Pushed back a night monster.","Drove away a night monster."].includes(result))||
      (action.type==="craft_tool"&&result===("Crafted "+blockToolLabels[action.tool]+"."))||
      (action.type==="craft_planks"&&result==="Crafted 4 planks from one log.")){
      void recordMemory(resident,"activity","Little Block Wilderness: "+result);
      if(action.type!=="move")blockTaskReply(d.id,d.taskId,"progress",result);
    }
    if(!wilderness.processing)$("lbw-status").textContent=resident.name+": "+result;
  }
});
$("lbw-run").addEventListener("click",()=>{
  if(!activeWilderness())return;
  if(wilderness.running){blockPause("Villagers paused. The spectator camera is still available.");return;}
  wilderness.running=true;wilderness.epoch++;
  blockConfig();blockControls();$("lbw-status").textContent="Villagers running. Waiting for the first local turn.";
  planBlockSocial(6500);
});
$("lbw-camera").addEventListener("change",()=>{wilderness.followId=$("lbw-camera").value||null;blockConfig();});
function assignBlockTasks(text,id,all,chatReply=false){
  if(!text||!activeWilderness())return "";
  const recipients=all?[...wilderness.agents]:wilderness.agents.has(id)?[[id,wilderness.agents.get(id)]]:[];
  if(!recipients.length)return "";
  blockSocialYield();
  const waitUntil=performance.now()+1500;
  // Invalidate every recipient before posting any updated task. Even an
  // already-running decision must echo the new per-resident token to apply.
  const assigned=recipients.map(([id,p])=>{
    const task={token:crypto.randomUUID(),text,priority:true,waitUntil,chatReply,chatUpdates:new Set()};
    wilderness.tasks.set(id,task);wilderness.queue.delete(id);wilderness.sent.delete(id);
    return {id,p,task};
  });
  for(const {id,p,task} of assigned){
    blockPost({kind:"lbw-task",id,taskId:task.token,text});
    if(chatReply)blockTaskReply(id,task.token,"receipt",blockTaskAcknowledgement(text));
    void recordMemory(p,"user","Little Block Wilderness task: "+text);
  }
  const to=all?"All "+assigned.length+" villagers":assigned[0].p.name;
  const status=to+": "+text+(wilderness.running?" (takes priority on the next available turns)":" (queued while paused)");
  $("lbw-task-status").textContent=status;
  return status;
}
$("lbw-task-form").addEventListener("submit",e=>{
  e.preventDefault();
  const text=$("lbw-task").value.trim().slice(0,160);
  if(assignBlockTasks(text,$("lbw-target").value,e.submitter?.id==="lbw-assign-all"))$("lbw-task").value="";
});
$("lbw-retry").addEventListener("click",()=>showBlockWorld(true));


const blockChatStore="nova-lbw-conversation-v1", blockChatMax=60;
let blockChatBusy=false, blockChatStop=false;
let blockChatRows=[];
try{
  const saved=JSON.parse(localStorage.getItem(blockChatStore));
  if(Array.isArray(saved))blockChatRows=saved.filter(r=>r&&["user","assistant","notice","social"].includes(r.role)&&
    typeof r.name==="string"&&typeof r.text==="string"&&Array.isArray(r.audience))
    .slice(-blockChatMax).map(r=>({role:r.role,name:r.name.slice(0,60),text:r.text.slice(0,600),
      sender:validIdentity(r.sender)?r.sender:null,audience:r.audience.filter(validIdentity).slice(0,6)}));
}catch{}
function drawBlockChat(){
  const list=$("lbw-chat-log");
  list.replaceChildren(...blockChatRows.map(row=>{
    const li=document.createElement("li"), name=document.createElement("strong"), text=document.createElement("span");
    name.textContent=row.name+": ";
    text.textContent=row.text;
    li.append(name,text);
    return li;
  }));
  list.scrollTop=list.scrollHeight;
}
function addBlockChat(row){
  blockChatRows=[...blockChatRows,row].slice(-blockChatMax);
  try{localStorage.setItem(blockChatStore,JSON.stringify(blockChatRows));}catch{}
  drawBlockChat();
}
function blockTaskAcknowledgement(text){
  const command=text.replace(/[.!]+$/,"");
  const activity=/^Gather (?:1|one) log$/i.test(command)?"look for a log":
    /^Gather\s/i.test(command)?command[0].toLowerCase()+command.slice(1):
    /^(?:Walk|Craft|Forage|Eat|Defend|Hold)\s/i.test(command)?command[0].toLowerCase()+command.slice(1):null;
  if(!wilderness.running)return activity?"Okay. I’ll "+activity+" when villagers resume.":"Okay. I’ll take up that task when villagers resume.";
  return activity?"Okay. I’ll "+activity+".":"Okay. I’ll work on that.";
}
function blockTaskReply(id,token,phase,text){
  const task=wilderness.tasks.get(id), p=wilderness.agents.get(id);
  if(!p||!task?.chatReply||task.token!==token||task.chatUpdates.has(phase))return;
  if(task.chatUpdates.has("complete")&&phase!=="receipt")return;
  task.chatUpdates.add(phase);
  addBlockChat({role:"notice",name:p.name+(phase==="receipt"?" · Task receipt":" · Game update"),
    text,sender:null,audience:[id]});
}
function seeBlockTaskPlan(id,token,plan){
  const task=wilderness.tasks.get(id);
  if(!plan||!task?.chatReply||task.token!==token)return;
  if(plan.goal==="User task completed"){
    blockTaskReply(id,token,"complete","The game confirmed this task is complete: "+task.text.replace(/[.!]+$/,"")+".");
  }else if(plan.goal==="User direction blocked"||plan.action?.type==="wait"&&/no reachable resource|no monster within reach/i.test(plan.reason)){
    blockTaskReply(id,token,"blocker","I’m waiting. "+plan.reason);
  }else if(plan.goal==="User asked to hold position"){
    blockTaskReply(id,token,"progress","The game is holding my position.");
  }
}
function blockChatControls(){
  const off=blockChatBusy||worldView!=="lbw"||!wilderness.agents.size;
  for(const id of ["lbw-chat-target","lbw-chat-text","lbw-chat-send"])$(id).disabled=off;
  $("lbw-chat-cancel").hidden=!blockChatBusy||blockChatStop;
  $("lbw-chat-task").disabled=off||!activeWilderness();
}
function blockChatRoster(){
  const target=$("lbw-chat-target"), old=target.value;
  target.replaceChildren(new Option("All villagers",""),...[...wilderness.agents].map(([id,p])=>new Option(p.name,id)));
  if(wilderness.agents.has(old))target.value=old;
  blockChatControls();
}
const chatSleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function stopBlockChat(){
  if(!blockChatBusy)return;
  blockChatStop=true;blockChatControls();
  $("lbw-chat-status").textContent="Will not start any more replies. The reply already generating may finish.";
}
async function localBlockChat(p,id,text,history){
  const state=await getBlockChatSnapshot(id);
  // Display confirmed plank status immediately, without depending on an older
  // running chat server's game-item list.
  if(/\bplanks?\b/i.test(text)&&/\b(?:inventory|how many|did you|do you have|have you got)\b/i.test(text)){
    if(state.availability==="unavailable")return "I don't have a verified game snapshot yet.";
    const count=state.inventory?.planks||0;
    return (state.availability==="current"?"The game shows ":"Last seen: ")+count+" plank"+(count===1?"":"s")+".";
  }
  const body=JSON.stringify({resident_id:id,model:p.model,name:p.name,traits:p.traits,state,
    message:text,history:history.filter(r=>r.role==="user"?r.audience.includes(id):r.sender===id)
      .slice(-8).map(r=>({role:r.role,content:r.text.slice(0,280)}))});
  const deadline=performance.now()+42000;
  while(!blockChatStop){
    let res, data;
    try{
      res=await fetch("/api/lbw/chat",{method:"POST",headers:{"Content-Type":"application/json"},body});
      data=await res.json();
    }catch{
      throw Object.assign(Error("Couldn't reach the local Society server."),{stop:true});
    }
    if(res.status===409&&performance.now()<deadline){
      $("lbw-chat-status").textContent="Waiting for the ongoing villager turn before "+p.name+" can reply.";
      await chatSleep(700);
      continue;
    }
    if(res.status===404)throw Object.assign(Error("Restart the local Society server to enable chat."),{stop:true});
    if(!res.ok||typeof data.reply!=="string"||!data.reply.trim())throw Error(
      typeof data.error==="string"?data.error:"No chat reply came back from the local model.");
    const reply=data.reply.trim().slice(0,600);
    // Protect the viewport during a rolling restart if an older chat backend is still serving.
    if(data.verified!==true&&(
      /[\x00-\x1f<>\[\]{}\x60*]|\b(?:analysis|system prompt|developer message|chain of thought|instructions are|stage direction)\b/i.test(reply)||
      /^(?:done|complete[.!]|success|you are |reply:|thoughts?:)/i.test(reply)||
      /\b(?:gathered|collected|mined|chopped|harvested|crafted|placed|built|killed|defeated|fled|walked|moved|escaped|ate|foraged|ran away|picked up)\b/i.test(reply))){
      return "I don't have a verified action to report. Check the Wilderness action log for actual results.";
    }
    return reply;
  }
}

const blockTaskLimits="Use one supported task: gather logs or other materials, walk north/south/east/west, forage, eat, defend from monsters, craft planks, a wooden axe or sword, or wait. Villagers cannot place blocks or build structures yet.";
function routeBlockChat(text,selectedId){
  let command=text.trim(), target=selectedId, named=null;
  const noGreeting=command.replace(/^(?:hey|hi|hello)\s+/i,"");
  for(const [id,p] of [...wilderness.agents].sort((a,b)=>b[1].name.length-a[1].name.length)){
    const name=p.name;
    if(noGreeting.slice(0,name.length).toLowerCase()!==name.toLowerCase()||
      !/^(?:$|[\s,:])/.test(noGreeting.slice(name.length)))continue;
    const rest=noGreeting.slice(name.length).replace(/^[\s,:]+/,"").trim();
    if(rest){named=id;command=rest;}
    break;
  }
  const explicitVerb=/^(?:mine|gather|collect|chop|get|find|go|get|walk|move|head|run|forage|eat|feed|defend|fight|attack|craft|make|build|place|put|drop|wait|stop|stay|stand|hold|dig|jump|break|pick|take|open|use|equip|climb|swim)\b/i;
  const raw=command.replace(/^please[\s,:]+/i,"").trim();
  const q=/\?|^(?:what|who|when|where|why|how|did|do|does|can|could|would|will|are|is|have|has|were|should|tell me|show me|i|we)\b/i;
  if(q.test(raw))return {kind:"talk"};
  if(!explicitVerb.test(raw)){
    if(/^(?:hey|hi|hello)\s+\S+\s+(?:please\s+)?(?:mine|gather|walk|place|build|craft|defend|eat|run|get)\b/i.test(text))
      return {kind:"blocked",reason:"I couldn't match that resident. Choose one name in Chat recipient, then send one instruction."};
    return {kind:"talk"};
  }
  if(named&&target&&target!==named)
    return {kind:"blocked",reason:"The name in your message doesn't match Chat recipient. Choose that resident or All villagers first."};
  if(named)target=named;
  const normalized=raw.toLowerCase().replace(/[.!]+$/,"").trim()
    .replace(/\s+(?:(?:inside|in|within)\s+(?:the\s+)?(?:game|world|wilderness)|please|for me)$/g,"")
    .trim();
  const blocked=reason=>({kind:"blocked",reason});
  if(/\b(?:then|and|before|after)\b|[;,\n]/.test(normalized))
    return blocked("Send one game instruction at a time. "+blockTaskLimits);
  if(/^(?:place|put|build)\b/.test(normalized)&&!/^build (?:a |an |one )?(?:wooden |wood )?(?:axe|sword)$/.test(normalized))
    return blocked("That task isn't supported. "+blockTaskLimits);
  if(/^run\s+(?:from\s+)?(?:a\s+|the\s+)?monster\b/.test(normalized))
    return blocked("Choose a direction to flee, like “Walk south,” or say “Defend against the monster.” No action was sent.");
  let task=null, m;
  if((m=/^(?:get|gather|collect|craft|make)\s+(?:(a|an|one|two|three|four|five|\d{1,2}|some)\s+)?(?:wooden |wood )?planks?$/.exec(normalized))){
    const amounts={a:1,an:1,one:1,two:2,three:3,four:4,five:5,some:1};
    const n=Math.max(1,Math.min(32,amounts[m[1]]||Number(m[1])||1));
    task="Craft "+n+(n===1?" plank":" planks");
  }else if((m=/^(?:go\s+)?(?:get|gather|collect|mine|chop|find|pick up|dig|break)\s+(?:(a|an|one|two|three|four|five|\d{1,2}|some)\s+)?(?:down\s+)?(?:the\s+)?(logs?|wood|trees?|dirt|sand|stones?|coal(?: ore)?|snow|leaves|leaf|berries|berry|food)$/.exec(normalized))){
    const quantities={a:1,an:1,one:1,two:2,three:3,four:4,five:5,some:1};
    const n=Math.max(1,Math.min(32,quantities[m[1]]||Number(m[1])||1));
    const material=/^(?:logs?|wood|trees?)$/.test(m[2])?"log":
      /^(?:berries|berry|food)$/.test(m[2])?"berries":/^(?:leaves|leaf)$/.test(m[2])?"leaves":
      m[2]==="stones"?"stone":m[2];
    if(!material.startsWith("coal"))task="Gather "+n+" "+material;
  }else if((m=/^(?:go|walk|move|head|run)\s+(?:(?:one|two|three|\d{1,2})\s+blocks?\s+)?(north|south|east|west)(?:\s+(one|two|three|\d{1,2})\s+blocks?)?$/.exec(normalized))){
    const number=normalized.match(/\b(one|two|three|\d{1,2})\s+blocks?\b/)?.[1];
    const n=Math.max(1,Math.min(20,({one:1,two:2,three:3})[number]||Number(number)||1));
    task="Walk "+m[1]+" "+n+(n===1?" block":" blocks");
  }else if((m=/^(?:craft|make|build)\s+(?:a |an |one )?(?:wooden |wood )?(axe|sword)$/.exec(normalized))){
    task="Craft a wooden "+m[1];
  }else if(/^forage(?: (?:for )?(?:a berry|berries|food))?$/.test(normalized))task="Forage for berries";
  else if(/^(?:eat(?: (?:a berry|berries|food|a snack))?|have a snack)$/.test(normalized))task="Eat berries";
  else if(/^(?:defend(?: against (?:a |the )?(?:night )?monsters?)?|fight (?:a |the )?(?:night )?monsters?)$/.test(normalized))task="Defend against the monster";
  else if(/^(?:wait(?: here)?|stop(?: moving)?|stay(?: here)?|stand still|hold position)$/.test(normalized))task="Hold position";
  if(!task)return blocked("I couldn't identify one supported game instruction in that. "+blockTaskLimits);
  return {kind:"task",task,id:target,all:!target};
}
$("lbw-chat-form").addEventListener("submit",async e=>{
  e.preventDefault();
  if(blockChatBusy||worldView!=="lbw")return;
  const text=$("lbw-chat-text").value.trim().slice(0,360), id=$("lbw-chat-target").value;
  if(!text)return;
  const explicit=e.submitter?.id==="lbw-chat-task", routed=routeBlockChat(text,id);
  if(routed.kind==="blocked"&&!explicit){
    $("lbw-chat-status").textContent=routed.reason;
    return;
  }
  if(explicit||routed.kind==="task"){
    const status=$("lbw-chat-status");
    if(routed.kind==="blocked"&&/can't|doesn't match|isn't supported|not match|direction to flee/i.test(routed.reason)){
      status.textContent=routed.reason;return;
    }
    if(!activeWilderness()){status.textContent="Connect to the Wilderness preview before assigning a game task.";return;}
    if(text.length>160){status.textContent="Keep an in-game task to 160 characters or fewer.";return;}
    const task=routed.kind==="task"?routed.task:text, who=routed.kind==="task"?routed.id:id;
    const result=assignBlockTasks(task,who,!who,true);
    if(result){
      $("lbw-chat-text").value="";
      const receipt="Assigned, not completed: "+result+". Check the Wilderness action log for verified results.";
      status.textContent=receipt;

    }
    return;
  }
  const entries=id?(wilderness.agents.has(id)?[[id,wilderness.agents.get(id)]]:[]):[...wilderness.agents];
  if(!entries.length)return;
  blockSocialYield();
  const previous=blockChatRows, status=$("lbw-chat-status"), failures=[];
  addBlockChat({role:"user",name:id?"You to "+entries[0][1].name:"You to all villagers",
    text,sender:null,audience:entries.map(([id])=>id)});
  $("lbw-chat-text").value="";
  blockChatBusy=true;blockChatStop=false;blockChatControls();
  let total=0;
  try{
    for(const [id,p] of entries){
      if(blockChatStop)break;
      // Leave room for ongoing game requests between multiple chat replies;
      // the server lock protects against conflicts with other local tabs.
      if(wilderness.processing||total)await chatSleep(725);
      if(blockChatStop)break;
      status.textContent=p.name+" is replying locally…";
      try{
        const reply=await localBlockChat(p,id,text,previous);
        if(reply){addBlockChat({role:"assistant",name:p.name,text:reply,sender:id,audience:[id]});total++;}
      }catch(err){failures.push(p.name+": "+err.message);if(err.stop)break;}
    }
    status.textContent=failures.length?failures.join(" • "):
      blockChatStop?"Remaining replies cancelled.":total===1?"1 reply.":total+" replies.";
  }finally{
    blockChatBusy=false;blockChatStop=false;blockChatControls();
    if(worldView==="lbw")$("lbw-chat-text").focus();
  }
});
$("lbw-chat-cancel").addEventListener("click",stopBlockChat);

const lbwSocialSetting=$("lbw-social"), lbwSocialStatus=$("lbw-social-status");
let blockSocialTimer=0, blockSocialController=null, blockSocialGeneration=0;
let blockSocialSkipUntil=0, blockSocialCursor=0, blockSocialFailures=0;
function blockSocialEligible(){
  return lbwSocialSetting.checked&&activeWilderness()&&wilderness.running&&!document.hidden&&wilderness.agents.size>=2;
}
function stopBlockSocial(){
  clearTimeout(blockSocialTimer);blockSocialTimer=0;
  blockSocialGeneration++;
  blockSocialController?.abort();
}
function planBlockSocial(ms=34000){
  if(!blockSocialEligible()||blockSocialTimer)return;
  blockSocialTimer=setTimeout(()=>{blockSocialTimer=0;void blockSocialExchange();},ms);
}
function blockSocialYield(){
  stopBlockSocial();
  blockSocialSkipUntil=Date.now()+4200;
  planBlockSocial(5000);
}
function humanBlockWork(){
  return blockChatBusy||Date.now()<blockSocialSkipUntil||[...wilderness.tasks.values()].some(t=>t.priority)||
    $("lbw-chat-text").value.trim().length>0||$("lbw-task").value.trim().length>0;
}
async function blockSocialSpeak(id,p,message,signal){
  const state=await getBlockChatSnapshot(id);
  if(signal.aborted||!blockSocialEligible()||humanBlockWork())return {skip:true};
  const r=await fetch("/api/lbw/chat",{method:"POST",headers:{"Content-Type":"application/json"},signal,
    body:JSON.stringify({resident_id:id,model:p.model,name:p.name,traits:p.traits,state,message,history:[]})});
  if(r.status===409)return {skip:true};
  if(!r.ok)throw Error("The local chat service couldn't generate a reply.");
  const data=await r.json(), line=typeof data.reply==="string"?data.reply.trim():"";
  if(data.fallback||data.verified||!line||line.length>320||
    /[\x00-\x1f<>\[\]{}\x60*]|\b(?:analysis|system prompt|chain of thought|gathered|collected|mined|chopped|harvested|crafted|placed|built|killed|defeated|fled|walked|moved|escaped|ate|foraged|ran away|picked up)\b/i.test(line))
    throw Error("The local model didn't produce a conversational reply.");
  return {line};
}
function addBlockSocialLine(speaker,listener,line){
  addBlockChat({role:"social",name:speaker.name+" → "+listener.name+" · Villager chat",
    text:line,sender:null,audience:[]});
}
async function blockSocialExchange(){
  if(!blockSocialEligible()||blockSocialController)return;
  if(humanBlockWork()||wilderness.processing){planBlockSocial(6500);return;}
  const residents=[...wilderness.agents], i=blockSocialCursor++%residents.length;
  const [aId,a]=residents[i], [bId,b]=residents[(i+1)%residents.length];
  const generation=blockSocialGeneration, controller=new AbortController();
  blockSocialController=controller;
  const available=()=>generation===blockSocialGeneration&&!controller.signal.aborted&&blockSocialEligible()&&!humanBlockWork();
  try{
    const topics=["camp","the weather","how to help each other","where to rest safely"];
    const topic=topics[(blockSocialCursor-1)%topics.length];
    const first=await blockSocialSpeak(aId,a,"Start a friendly conversation with "+b.name+
      " about "+topic+". Say one short line directly to "+b.name+". Talk, don't claim a new game action.",controller.signal);
    if(!available()||first.skip)return;
    addBlockSocialLine(a,b,first.line);
    for(let i=0;i<5&&wilderness.processing&&available();i++)await chatSleep(450);
    if(!available())return;
    const second=await blockSocialSpeak(bId,b,a.name+" just said this to you: "+JSON.stringify(first.line)+
      " Reply directly to "+a.name+" in one short line. Don't claim a new game action.",controller.signal);
    if(!available()||second.skip)return;
    addBlockSocialLine(b,a,second.line);
    blockSocialFailures=0;
  }catch(error){
    if(!available())return;
    blockSocialFailures++;
    if(blockSocialFailures>=2){
      lbwSocialSetting.checked=false;
      lbwSocialStatus.textContent="Villager conversations paused after the local model couldn't reply.";
    }
  }finally{
    blockSocialController=null;
    planBlockSocial();
  }
}
lbwSocialSetting.addEventListener("change",()=>{
  blockSocialFailures=0;
  if(lbwSocialSetting.checked){
    lbwSocialStatus.textContent="Villagers can talk to one another while the world runs.";
    planBlockSocial(6500);
  }else{
    stopBlockSocial();lbwSocialStatus.textContent="Off. Your own chat still works.";
  }
});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)stopBlockSocial();else planBlockSocial();
});
drawBlockChat();
const aicivFrame=$("aiciv-frame");
function shareAicivRoster(){
  if(worldView!=="aiciv"||aicivFrame.hidden)return;
  const roster=people.map(p=>({name:p.name,model:p.model,traits:p.traits,memory_id:identity(p)}));
  aicivFrame.contentWindow?.postMessage({type:"nova-aiciv-roster-v1",roster},aicivOrigin);
}
aicivFrame.addEventListener("load",shareAicivRoster);
async function selectGame(next){
  const generation=++gameVersion, last=worldView;
  worldView=next;
  for(const view of ["city","aiciv","lbw"]){
    $("select-"+view).setAttribute("aria-pressed",String(view===next));
    $(view+"-world").hidden=view!==next;
  }
  if(last==="aiciv"&&next!=="aiciv"&&aicivFrame.hasAttribute("src"))
    aicivFrame.contentWindow?.postMessage({type:"nova-aiciv-pause-v1"},aicivOrigin);
  if(last==="lbw"&&next!=="lbw"){blockPause();stopBlockChat();}
  if(next==="city"){window.drawNova3D?.();return;}
  if(running||busy){running=false;stopAfterTurn=true;clearTimeout(timer);render();}
  if(next==="lbw"){showBlockWorld();return;}
  const status=$("aiciv-status");
  status.textContent="Checking the local AICiv viewer.";
  try{
    const response=await fetch("/api/aiciv",{cache:"no-store"});
    const report=await response.json();
    if(generation!==gameVersion)return;
    if(!response.ok||!report.ready)throw Error("Not running");
    if(!aicivFrame.hasAttribute("src"))aicivFrame.src=aicivUrl;
    aicivFrame.hidden=false;
    shareAicivRoster();
    status.textContent="AICiv runs in a separate local world. City simulation is paused.";
  }catch{
    if(generation!==gameVersion)return;
    aicivFrame.hidden=true;aicivFrame.removeAttribute("src");
    status.textContent="AICiv is not running yet. You can switch back to your city without losing progress.";
  }
}
$("select-city").addEventListener("click",()=>selectGame("city"));
$("select-aiciv").addEventListener("click",()=>selectGame("aiciv"));
$("aiciv-retry").addEventListener("click",()=>selectGame("aiciv"));
$("select-lbw").addEventListener("click",()=>selectGame("lbw"));
reset();checkModels();loadMemoryProfiles();window.addEventListener("focus",checkModels);

/* The 3D camera observes the same positions and game state as the map. */
(() => {
  const canvas=$("scene-3d"), ctx=canvas.getContext("2d"), map=$("map");
  if(!ctx){$("view-3d").disabled=true;return;}
  let enabled=false, pending=false, angle=-.30, zoom=1, grabbed=null;
  let faces=[], labels=[], view, sky;
  const CHALK="#e5f6ce";
  const num=(x,min,max)=>Math.max(min,Math.min(max,x));
  const rect=(x,z,w,d,h=0)=>[[x,z,h],[x+w,z,h],[x+w,z+d,h],[x,z+d,h]];
  function tint(hex,m) {
    const n=parseInt(hex.slice(1),16);
    return "#"+[n>>16,(n>>8)&255,n&255].map(x=>Math.min(255,Math.round(x*m)).toString(16).padStart(2,"0")).join("");
  }
  function project([x,z,h]) {
    const dx=x-view.x,dz=z-view.z, rx=dx*view.c-dz*view.s, rz=dx*view.s+dz*view.c;
    return [view.w*.5+rx*view.scale,view.h*.52+(rz*.64-h*.93)*view.scale,rz*.93+h*.64];
  }
  function poly(points,colour,base=false) {
    const xy=points.map(project);
    if(base){paint(xy,colour);return;}
    faces.push({xy,colour,depth:xy.reduce((n,p)=>n+p[2],0)/xy.length});
  }
  function paint(xy,colour) {
    ctx.beginPath(); ctx.moveTo(xy[0][0],xy[0][1]);
    for(const p of xy.slice(1))ctx.lineTo(p[0],p[1]);
    ctx.closePath();ctx.fillStyle=colour;ctx.fill();
  }
  function prism(bottom,top,col){
    for(let i=0;i<bottom.length;i++){const j=(i+1)%bottom.length;poly([bottom[i],bottom[j],top[j],top[i]],tint(col,[.83,.67,.95,.73][i%4]));}
    poly(top,col);
  }
  function box(x,z,h,w,d,height,col){prism(rect(x,z,w,d,h),rect(x,z,w,d,h+height),col);}
  function ring(x,z,r,h,n=12){
    return Array.from({length:n},(_,i)=>[x+Math.cos(i*2*Math.PI/n)*r,z+Math.sin(i*2*Math.PI/n)*r,h]);
  }
  function cone(x,z,r,h,height,col){
    const b=ring(x,z,r,h,8);b.forEach((p,i)=>poly([p,b[(i+1)%8],[x,z,h+height]],tint(col,i<4?.73:.93)));
  }
  function tree(x,z,s=1){
    box(x-2*s,z-2*s,0,4*s,4*s,15*s,"#705744");
    cone(x,z,15*s,10*s,28*s,"#4b7751");cone(x,z,11*s,23*s,22*s,"#6d9156");
  }
  function building(x,z,w,d,height,walls,roof,kind){
    poly(rect(x+5,z+8,w+9,d+9), "#354d42",true);
    box(x,z,0,w,d,height,walls);
    if(kind==="home"){
      const a=[x-5,z-5,height], b=[x+w+5,z-5,height], c=[x+w+5,z+d+5,height], e=[x-5,z+d+5,height];
      const l=[x-5,z+d/2,height+25], r=[x+w+5,z+d/2,height+25];
      poly([a,b,r,l],tint(roof,.83));poly([l,r,c,e],roof);poly([a,l,e],tint(roof,.72));poly([b,r,c],tint(roof,.75));
      box(x+w*.76,z+d*.4,height+16,11,12,20,"#8b7061");
    } else {
      box(x-4,z-4,height,w+8,d+8,5,roof);
      box(x+w*.54,z+d*.2,height+5,27,23,10,"#728789");
    }
    for(let a=14;a<w-12;a+=25){
      if(Math.abs(a-w/2)<18)continue;
      poly([[x+a,z+d+.2,12],[x+a+15,z+d+.2,12],[x+a+15,z+d+.2,27],[x+a,z+d+.2,27]],night()?"#ffdc91":"#b5d8b8");
    }
    const door=kind==="home"&&x===126&&world.door;
    const mid=x+w/2;
    poly([[mid-7,z+d+.5,0],[mid+7,z+d+.5,0],[mid+7,z+d+.5,22],[mid-7,z+d+.5,22]],door?"#ff8664":"#314243");
    if(door)labels.push({at:[mid,z+d+3,26],text:"BROKEN",colour:"#ffb296"});
    if(kind==="shop"){
      for(let i=0;i<8;i++)box(x+5+i*(w-10)/8,z+d,25,(w-10)/8,12,3,i%2?"#abc199":"#608886");
    }
  }
  function car(x,z,col){
    box(x,z,2,32,16,9,col);box(x+8,z+2,11,17,12,6,"#365968");
    for(const a of [3,23]){box(x+a,z-1,0,7,3,7,"#18262b");box(x+a,z+14,0,7,3,7,"#18262b");}
  }
  function city(){
    poly(rect(26,33,741,691),"#537760",true);
    poly(rect(26,209,720,162),"#a9ab94",true);
    poly(rect(27,241,711,82),"#4e5758",true);
    poly(rect(27,214,711,12),"#b2baa7",true);poly(rect(27,345,711,14),"#c0c1a7",true);
    for(let x=42;x<730;x+=39)poly(rect(x,281,23,2),"#dfc091",true);
    for(const x of [110,680]){
      for(let y=250;y<320;y+=9)poly(rect(x-9,y,18,3),"#dfe1c1",true);
    }
    poly([[775,4,0],[895,4,0],[895,744,0],[775,744,0],[748,640,0],[756,554,0],[726,522,0],[771,375,0],[737,300,0],[804,225,0],[756,125,0]],"#367e84",true);
    for(let y=40;y<733;y+=30)poly(rect(805+(y%65)*.36,y,30,2),"#69a4a4",true);
    for(const [x,z,w,d] of [[87,65,215,129],[354,63,190,132],[577,64,125,130],[77,375,194,106],[300,375,209,107],[552,374,173,109]])poly(rect(x,z,w,d),"#6d896b",true);
    for(const [x,z,w,d] of [[184,174,12,45],[434,171,12,48],[628,175,13,44],[164,351,12,51],[340,352,14,75],[657,353,15,65]])poly(rect(x,z,w,d),"#b6b79a",true);
    poly(rect(594,90,85,73),"#729361",true);poly(rect(594,125,85,2),"#b6c78d",true);
    poly(ring(441,438,25,0,16),"#438c8b",true);
    if(world.flood){
      poly([[620,248,0],[669,235,0],[734,269,0],[748,331,0],[700,347,0],[612,326,0]],"#529da6",true);
      for(let y=267;y<337;y+=14)poly(rect(649+((y%5)*5),y,38,2),"#81d4d1",true);
    }
    building(126,85,127,83,49,"#b77d64","#bf8871","home");
    building(372,81,139,84,41,"#6e969a","#98ada3","shop");
    building(110,403,118,65,46,"#aaa27b","#758a7e","home");
    building(581,402,114,56,49,"#84999a","#adbdad","hall");
    for(const [x,z,s] of [[92,78,1],[281,74,1.1],[291,166,.8],[350,68,.85],[535,177,.9],[722,105,1],[705,196,1],[88,446,1],[255,453,.8],[311,398,1],[377,464,1],[487,456,.8],[522,407,1],[715,470,1],[741,395,.9]])tree(x,z,s);
    for(const [x,z] of [[82,232],[219,234],[469,231],[635,231],[261,336],[515,335]]){
      box(x,z,0,3,3,26,"#35434a");box(x,z,25,7,4,3,"#f3d8a6");
    }
    car(244,256,"#d6a776");car(492,295,"#92ae9d");
    poly(rect(345,383,19,199),"#b6b79a",true);
    poly(rect(83,546,621,51),"#566b62",true);
    poly(rect(83,567,621,13),"#c1ba9d",true);
    for(const [x,z,w,d] of [[115,597,112,112],[236,615,86,94],[433,615,87,94],[571,596,135,114]])poly(rect(x,z,w,d),"#738a65",true);
    for(const [x,z,w,d] of [[165,573,10,43],[273,573,10,62],[470,573,10,62],[632,573,10,40]])poly(rect(x,z,w,d),"#bcbd9e",true);
    building(126,639,83,43,27,"#9b8466","#b7a584","shop");
    for(const x of [115,137,188,211])box(x,693,0,16,7,7,"#aa8057");
    for(const x of [588,619,651,681])for(const z of [635,678])tree(x,z,.72);
    for(const id of plotIds){
      const [x,z]=nodes[id], stage=world.plots[id];
      if(stage===3)building(x-35,z+12,70,50,31,id==="birch"?"#c99171":"#7f9b9b","#b88464","home");
      else if(stage===2)box(x-34,z+12,0,68,48,6,"#a6ad9e");
      else if(stage===1)poly(rect(x-34,z+12,68,48),"#a79f79",true);
      labels.push({at:[x,z+35,stage===3?68:8],text:places[id].toUpperCase(),colour:"#e1efd3",small:true});
    }
    for(const [text,at] of [["SOUTH COMMONS",[355,530,7]],["LUMBER YARD",[170,657,53]],["ORCHARD",[638,680,40]]])labels.push({at,text,colour:"#e1efd3",small:true});
    for(const [text,at] of [["CEDAR HOUSE",[192,127,89]],["HARDWARE & GOODS",[441,117,63]],["WREN HOUSE",[169,430,86]],["CIVIC HALL",[637,431,71]],["WILLOW PARK",[389,459,9]]]){
      labels.push({at,text,colour:"#e1efd3",small:true});
    }
  }
  function villager(p,i){
    const m=$("person-"+i)?.transform.baseVal.getItem(0)?.matrix;
    if(!m)return;
    const [ox,oz]=markerOffsets[i], x=m.e-ox*.15,z=m.f-oz*.15;
    const walking=walkers.has(i), gait=walking?Math.sin(walkers.get(i)*.011)*5:0;
    const chosen=watched===p.name, skin=["#bb825e","#e8b18d","#8f5947","#ddad85","#c18865","#ad7555"][i];
    const hair=["#2b2624","#5e4639","#26252b","#8a5631","#302d32","#2c3437"][i];
    poly(ring(x,z,chosen?19:12,0),chosen?"#dcf0ab":"#385348",true);
    const h=12+(i%3);
    for(const sign of [-1,1]){
      box(x+sign*4-2,z-3+sign*gait,0,4,6,h,"#344859");
      box(x+sign*4-2,z-4+sign*gait,0,4,7,3,"#27353b");
      box(x+sign*9-2,z-2-sign*gait*.75,12,4,5,13,tint(p.color,.75));
    }
    box(x-7,z-4,h,14,9,15,p.color);
    box(x-5,z-4,h+15,10,9,10,skin);
    box(x-5.4,z-4.3,h+23,10.8,9.5,4,hair);
    if(i===1||i===4)box(x-4,z-4,h+26,9,8,3,tint(p.color,.8));
    labels.push({at:[x,z,h+35],text:p.name,colour:chosen?CHALK:"#fff8e9",person:true});
  }
  function draw() {
    pending=false;if(!enabled||document.hidden)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
    const dpr=Math.min(devicePixelRatio||1,1.5);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    ctx.setTransform(dpr,0,0,dpr,0,0);
    let x=450,z=370;
    if($("follow-3d").checked&&watched){
      const i=people.findIndex(p=>p.name===watched), m=i<0?null:$("person-"+i)?.transform.baseVal.getItem(0)?.matrix;
      if(m){x=m.e;z=m.f-15;}
    }
    const follow=$("follow-3d").checked&&!!watched;
    view={w,h,x,z,s:Math.sin(angle),c:Math.cos(angle),scale:Math.min(w/1040,h/650)*zoom*(follow?2:1)};
    sky=ctx.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,world.storm||night()?"#1b3442":"#385f67");sky.addColorStop(1,"#172931");
    ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
    faces=[];labels=[];city();people.forEach(villager);
    faces.sort((a,b)=>a.depth-b.depth);faces.forEach(f=>paint(f.xy,f.colour));
    for(const l of labels){
      const [px,py]=project(l.at);if(px<0||px>w||py<0||py>h)continue;
      ctx.font=(l.person?"750 ":"600 ")+(l.small?9:12)+"px Segoe UI,sans-serif";
      ctx.textAlign="center";ctx.lineWidth=l.person?4:3;ctx.strokeStyle="#1b3333";
      ctx.strokeText(l.text,px,py);ctx.fillStyle=l.colour;ctx.fillText(l.text,px,py);
    }
    canvas.dataset.bodies=String(people.length);
    canvas.dataset.faces=String(faces.length);
  }
  function request(){if(enabled&&!pending){pending=true;requestAnimationFrame(draw);}}
  window.drawNova3D=request;
  function set(flag){
    enabled=flag;map.classList.toggle("is-3d",flag);canvas.hidden=!flag;$("camera-controls").hidden=!flag;
    $("view-3d").setAttribute("aria-pressed",String(flag));$("view-map").setAttribute("aria-pressed",String(!flag));
    request();
  }
  $("view-3d").addEventListener("click",()=>set(true));$("view-map").addEventListener("click",()=>set(false));
  $("camera-left").addEventListener("click",()=>{angle-=.28;request();});
  $("camera-right").addEventListener("click",()=>{angle+=.28;request();});
  $("camera-in").addEventListener("click",()=>{zoom=num(zoom*1.2,.62,2.2);request();});
  $("camera-out").addEventListener("click",()=>{zoom=num(zoom/1.2,.62,2.2);request();});
  $("camera-reset").addEventListener("click",()=>{angle=-.30;zoom=1;$("follow-3d").checked=false;request();});
  $("follow-3d").addEventListener("change",request);
  canvas.addEventListener("pointerdown",e=>{grabbed=e.clientX;canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener("pointermove",e=>{if(grabbed!==null){angle+=(e.clientX-grabbed)*.008;grabbed=e.clientX;request();}});
  for(const ev of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(ev,()=>{grabbed=null;});
  new ResizeObserver(request).observe(map); document.addEventListener("visibilitychange",request);
})();
