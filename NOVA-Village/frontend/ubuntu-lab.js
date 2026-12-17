"use strict";
const el=id=>document.getElementById(id), api="/api/ubuntu-lab";
let selected=1, slots=[], ready=false, busy=false, seq=0, url=null;
const chats={1:[],2:[]}, pending=new Set(), chosen={1:"",2:""};
const launchKey="nova-ubuntu-open-agent";
const requestedAgent=new URLSearchParams(location.search).get("agent");
let welcomeAgents=[], launchAgent=null;
try {
  const ticket=JSON.parse(sessionStorage.getItem(launchKey));
  if (ticket?.agent===requestedAgent) {
    sessionStorage.removeItem(launchKey); // Refreshing never starts another guest.
    if (Date.now()-ticket.time>=0 && Date.now()-ticket.time<120000) launchAgent=requestedAgent;
  }
} catch (_) { /* Manual Start desktop still works without session storage. */ }
const current=()=>slots.find(s=>s.id===selected);
const goalPending=new Set();
const goalMessage={};
let pollingState=false, goalLogKey="", historyKey="";

async function req(path,data){
  const r=await fetch(path,data===undefined?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  if(!r.ok){let detail;try{detail=(await r.json()).detail;}catch{}throw Error(typeof detail==="string"&&detail!=="Not Found"?detail:"Ubuntu Lab isn’t responding. Restart the Village server and refresh.");}
  return r.json();
}
const status=x=>{el("status").textContent=x;};
function render(){
  const s=current(), dropdown=el("agent");
  for(let i=1;i<=2;i++){
    const g=slots.find(g=>g.id===i), b=el("desktop-"+i);
    b.textContent="Desktop "+i+(g?" · "+g.name:" · off");b.setAttribute("aria-pressed",String(i===selected));
  }
  el("availability").textContent=ready?"Ubuntu runtime verified. Desktops start only when you choose.":"Ubuntu runtime is not ready.";
  dropdown.value=s?s.agent_id:(chosen[selected]||"");dropdown.disabled=!selected||!!s||busy;
  el("start").disabled=!selected||!ready||busy||!!s||!dropdown.value;el("stop").disabled=!s||busy;
  const linkedAgent=s?.agent_id||dropdown.value||requestedAgent;
  const back=new URL("/",location.origin);
  if (linkedAgent) {
    back.searchParams.set("desktop","novaos");
    back.searchParams.set("agent",linkedAgent);
  }
  el("switch-novaos").href=back.href;
  el("web-open").disabled=!s;
  const goal=s?.goal, active=goal?.status==="running", inFlight=goalPending.has(selected);
  el("desktop-heading").textContent=s?"Ubuntu desktop: "+s.name:"Ubuntu desktop";
  const preview=el("preview-state");
  preview.dataset.state=s?"live":"offline";
  preview.textContent=!s?"Desktop off":active?"Goal running":s.agent_running?"Background mode":"Guest running";
  el("goal-start").disabled=!s||s.agent_running||active||inFlight;
  el("goal-cancel").disabled=!s||!active||inFlight;
  el("goal-status").textContent=goalMessage[selected]||(goal?
    (goal.status==="running"?"Working on the goal.":goal.status==="cancelled"?"Goal cancelled.":goal.status==="finished"?"Goal finished. Check the activity and preview.":"Goal stopped. Review the log."):
    (s?.agent_running?"Pause the background agent before starting a goal.":""));
  const events=Array.isArray(goal?.events)?goal.events:[];
  const nextGoalKey=JSON.stringify([selected,events]);
  if(nextGoalKey!==goalLogKey){
    goalLogKey=nextGoalKey;
    const log=el("goal-log");
    log.replaceChildren(...events.map(text=>{const row=document.createElement("li");row.textContent=text;return row;}));
    log.scrollTop=log.scrollHeight;
  }

  el("send").disabled=!s||pending.has(selected);
  el("start-agent").disabled=!s||s.agent_running||busy||active||inFlight;
  el("pause-agent").disabled=!s||!s.agent_running||busy;
  el("activity").textContent=s?.activity||"";
  const messages=(chats[selected]||[]).slice(-10);
  const nextHistoryKey=JSON.stringify([selected,messages]);
  if(nextHistoryKey!==historyKey){
    historyKey=nextHistoryKey;
    const history=el("history");
    history.replaceChildren(...messages.map(x=>{const p=document.createElement("p");p.textContent=x;return p;}));
    history.scrollTop=history.scrollHeight;
  }
}
function clear(){
  seq++;if(url){URL.revokeObjectURL(url);url=null;}
  el("screen").hidden=true;el("screen").removeAttribute("src");el("placeholder").hidden=false;
  el("placeholder").textContent=current()?"Waiting for Ubuntu to draw its display.":
    selected?"Choose an agent and start the desktop.":"No slot selected. Choose a desktop above to view it.";
}
async function restoreChat(slot){
  if(!slots.some(g=>g.id===slot))return;
  try{
    const m=await req(api+"/"+slot+"/memory");
    chats[slot]=m.entries.map(e=>e.source+" · "+(e.role==="user"?"You":e.role)+": "+e.text);
    if(selected===slot)render();
  }catch{}
}
async function state(){
  if(pollingState)return false;
  pollingState=true;
  try{const data=await req(api);slots=data.slots;ready=data.ready;render();return true;}
  catch(e){ready=false;el("availability").textContent=e.message;el("start").disabled=true;return false;}
  finally{pollingState=false;}
}
async function frames(){
  const s=selected,v=seq;
  try{if(!document.hidden&&current()){
    const r=await fetch(api+"/"+s+"/screen",{cache:"no-store",signal:AbortSignal.timeout(7000)});
    if(r.ok){const img=await r.blob();if(v===seq&&s===selected){
      const prev=url;url=URL.createObjectURL(img);
      el("screen").src=url;el("screen").hidden=false;el("placeholder").hidden=true;
      if(prev)URL.revokeObjectURL(prev);
    }}
  }}catch{}
  setTimeout(frames,700);
}
async function action(kind){
  if(busy||!selected)return;
  if(kind==="start"&&(!ready||current()||!el("agent").value))return;
  if(kind==="stop"&&!confirm("Stop Ubuntu? Open windows and temporary Ubuntu files will be lost. Agent memory is kept."))return;
  const s=selected,a=el("agent").value;
  if(kind==="start"&&slots.some(g=>g.agent_id===a)){
    selectSlot(slots.find(g=>g.agent_id===a).id);
    status("This agent already has an Ubuntu desktop. Reopened its view.");
    return;
  }
  busy=true;render();
  status(kind==="start"?"Starting Ubuntu. The first boot can take a few minutes.":"Stopping this live desktop.");
  try{await req(api+"/"+s+"/"+kind,kind==="start"?{agent_id:a}:{});
    await state();clear();if(kind==="start")void restoreChat(s);if(selected===s)status(kind==="start"?(current()?.resumed?"Ubuntu desktop restored.":"In the preview, choose Ubuntu (safe graphics), then Try Ubuntu."):"Desktop stopped. Agent memory kept.");
  }catch(e){
    if (kind==="start") {
      // A concurrent click in another tab may already have started this same agent.
      await state();
      const existing=slots.find(slot=>slot.agent_id===a);
      if (existing) {
        selectSlot(existing.id);
        status("This agent's Ubuntu desktop is already open.");
        return;
      }
    }
    status(e.message);
  }finally{busy=false;render();}
}
function selectSlot(i) {
  selected=i;status("");clear();render();void restoreChat(i);
}
for(let i=1;i<=2;i++)el("desktop-"+i).onclick=()=>selectSlot(i);
el("agent").onchange=e=>{chosen[selected]=e.target.value;render();};
el("start").onclick=()=>action("start");el("stop").onclick=()=>action("stop");
async function agentAction(kind){
  if(busy||!current())return;
  const slot=selected;
  busy=true;render();
  try{await req(api+"/"+slot+"/agent/"+kind,{});await state();}
  catch(e){status(e.message);}
  finally{busy=false;render();}
}
el("start-agent").onclick=()=>agentAction("start");
el("pause-agent").onclick=()=>agentAction("pause");
const input=async data=>{if(current())try{await req(api+"/"+selected+"/input",data);}catch(e){status(e.message);}};
el("screen").onclick=e=>{const b=e.currentTarget.getBoundingClientRect();el("viewport").focus();input({x:(e.clientX-b.left)/b.width,y:(e.clientY-b.top)/b.height});};
const keys={" ":"spc",Enter:"ret",Escape:"esc",Tab:"tab",Backspace:"backspace",ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right"};
el("viewport").onkeydown=e=>{if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;const key=keys[e.key]||(/^[a-z0-9]$/.test(e.key)?e.key:null);if(key){e.preventDefault();input({key});}};
el("web-handoff").onsubmit=e=>{
  e.preventDefault();
  const guest=current(), query=el("web-query").value.trim();
  if (!guest || !query || query.length>180) return;
  const target=new URL("/",location.origin);
  target.searchParams.set("desktop","novaos");
  target.searchParams.set("agent",guest.agent_id);
  // The fragment stays in the browser. Village strips it after prefilling.
  target.hash=new URLSearchParams({webDraft:query}).toString();
  const link=document.createElement("a");
  link.href=target.href;
  link.target="_blank";
  link.rel="noopener noreferrer";
  link.click();
  el("web-status").textContent="The draft opens in NovaOS. Ubuntu stays open here.";
};
async function goalAction(kind){
  const s=selected,g=current(),value=el("goal-text").value.trim();
  if(!g||goalPending.has(s)||(kind==="start"&&(!value||g.agent_running||g.goal?.status==="running")))return;
  goalPending.add(s);goalMessage[s]="";render();
  try {
    const goal=await req(api+"/"+s+"/goal/"+kind,kind==="start"?{text:value}:{});
    if(current()?.id===s&&g.agent_id===current()?.agent_id){
      current().goal=goal;
      
    }
    await state();
  }catch(e){goalMessage[s]=e.message;}
  finally{goalPending.delete(s);render();}
}
el("goal-form").onsubmit=e=>{e.preventDefault();void goalAction("start");};
el("goal-cancel").onclick=()=>goalAction("cancel");
el("chat").onsubmit=async e=>{
  e.preventDefault();const s=selected,g=current(),t=el("message").value.trim();if(!g||!t||pending.has(s))return;
  pending.add(s);el("message").value="";chats[s].push("You: "+t);render();
  try{const r=await req(api+"/"+s+"/chat",{text:t});chats[s].push(g.name+": "+r.reply);}
  catch(e){chats[s].push(e.message);}finally{pending.delete(s);render();}
};
(async()=>{
  try{
    welcomeAgents=(await req("/agents")).filter(a=>a.provider==="ollama");
    el("agent").replaceChildren(new Option("Choose a local agent",""),
      ...welcomeAgents.map(a=>new Option(a.name+" ("+a.model+")",a.id)));
  }catch(e){status(e.message);}
  const connected=await state();
  if (requestedAgent && welcomeAgents.some(a=>a.id===requestedAgent)) {
    const existing=slots.find(slot=>slot.agent_id===requestedAgent);
    if (existing) {
      selectSlot(existing.id);
      status("This agent's Ubuntu desktop is already open.");
    } else {
      const available=[1,2].find(i=>!slots.some(slot=>slot.id===i));
      if (available === undefined) {
        selectSlot(0);
        status("Both Ubuntu slots are occupied. Existing desktops were left alone. You can switch to NovaOS or choose a slot above.");
      } else {
        chosen[available]=requestedAgent;
        selectSlot(available);
        if (connected && ready && launchAgent===requestedAgent) await action("start");
        else if (!connected || !ready) status("Ubuntu is not available. Switch to NovaOS to use this agent's other desktop.");
      }
    }
  } else {
    if (requestedAgent) status("Ubuntu needs a local Ollama agent. Choose one or switch to NovaOS.");
    void restoreChat(selected);
  }
  frames();setInterval(state,4000);
})();
