"use strict";
const el=id=>document.getElementById(id);
const btn=el("refresh"), stamp=el("updated"), badge=el("connection");
const appLinks=Object.freeze({"village":"http://127.0.0.1:8000/","from_zero":"http://127.0.0.1:5000/","from-zero":"http://127.0.0.1:5000/","society":"http://127.0.0.1:8765/"});
let inFlight=false, last=null;
const number=n=>typeof n==="number"&&Number.isFinite(n);
const pct=n=>number(n)?Math.round(n)+"%":"—";
const size=n=>number(n)?(n/(2**30)).toFixed(1)+" GiB":"Unavailable";
function uptime(n){if(!number(n))return "—";const m=Math.floor(n/60), days=Math.floor(m/1440), hours=Math.floor((m%1440)/60);return [days?days+"d":"",hours?hours+"h":"",m%60+"m"].filter(Boolean).join(" ");}
function text(tag,value,cls){const node=document.createElement(tag);node.textContent=value;if(cls)node.className=cls;return node;}
function meter(bar,value){bar.hidden=!number(value);if(!bar.hidden)bar.value=Math.min(100,Math.max(0,value));}
function models(parent,list,loaded){
  parent.replaceChildren();
  for(const item of list || []){
    const row=text("li","","item"), label=text("span",item.name);
    if(number(item.size_bytes))label.append(text("small",size(item.size_bytes)+(loaded&&number(item.vram_bytes)?" · "+size(item.vram_bytes)+" VRAM":"")));
    row.append(label);parent.append(row);
  }
  if(!parent.children.length)parent.append(text("li",loaded?"No models reported as loaded.":"No installed models reported.","item"));
}
function render(data){
  const desktop = {running:"Windows host is running. Confirm the PC says Online after signing in with Google.", starting:"Windows host is starting.", stopping:"Windows host is stopping.", stopped:"Windows host is installed but not running.", paused:"Windows host is paused.", not_installed:"Windows host is not installed."};
  el("desktop-status").textContent=desktop[data.remote_desktop?.state]||"Windows host status unavailable. Check your PC in Chrome Remote Desktop.";
  if(data.host)el("host").textContent=data.host;
  const cpu=data.cpu?.percent, mem=data.memory||{};
  el("cpu").textContent=pct(cpu);meter(el("cpu-bar"),cpu);
  el("memory").textContent=pct(mem.percent);meter(el("memory-bar"),mem.percent);
  el("memory-detail").textContent=number(mem.total_bytes)?size(mem.used_bytes)+" / "+size(mem.total_bytes):"Unavailable";
  el("uptime").textContent=uptime(data.uptime_seconds);
  el("drives").replaceChildren();
  for(const d of data.storage||[]){
    const card=text("div","","metric"), bar=document.createElement("progress");
    bar.max=100;bar.setAttribute("aria-label","Disk usage on "+d.name);meter(bar,d.percent);
    card.append(text("span","Disk "+d.name),text("strong",pct(d.percent)),text("small",size(d.used_bytes)+" / "+size(d.total_bytes)),bar);el("drives").append(card);
  }
  const serviceList=el("services");serviceList.replaceChildren();
  for(const s of data.services||[]){
    const row=text("li","","item"), label=text("span",s.name), action=text("span","");
    const state=text("span",s.state==="online"?"Online":s.state==="error"?"Not responding":"Offline","state");state.dataset.state=s.state;
    action.append(state);
    if(s.state==="online"&&appLinks[s.id]){
      const a=text("a","Open","app-link");a.href=appLinks[s.id];a.target="_blank";a.rel="noopener noreferrer";a.style.marginLeft="6px";action.append(a);
    }
    row.append(label,action);serviceList.append(row);
  }
  const ai=data.ollama||{};
  el("ollama-status").textContent=ai.online?"Ollama is responding on this PC.":"Ollama is offline or not responding.";
  models(el("installed"),ai.installed,false);models(el("loaded"),ai.loaded,true);
}
async function refresh(){
  if(inFlight)return;inFlight=true;btn.disabled=true;
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),9000);
  try{
    const res=await fetch("/api/status",{cache:"no-store",signal:controller.signal});
    if(!res.ok)throw Error("no response");
    const data=await res.json();if(!data.cpu||!data.memory||!Array.isArray(data.services))throw Error("wrong backend");
    render(data);last=new Date(data.sampled_at||Date.now());badge.textContent="● LIVE";badge.dataset.state="live";
    stamp.textContent="Updated at "+last.toLocaleTimeString();
  }catch{
    badge.textContent=last?"STALE":"OFFLINE";badge.dataset.state="offline";
    stamp.textContent=last?"Backend unreachable. Last update "+last.toLocaleTimeString():"Start NOVA Remote’s Windows backend to connect.";
    if(!last)el("ollama-status").textContent="Waiting for Windows backend.";
  }finally{clearTimeout(timeout);inFlight=false;btn.disabled=false;}
}
btn.addEventListener("click",refresh);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
refresh();setInterval(()=>{if(!document.hidden)refresh();},5000);
