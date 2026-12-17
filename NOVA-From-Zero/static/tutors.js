"use strict";
(() => {
  const el=id=>document.getElementById(id);
  if (!el("tutors")) return;
  const api="/api/tutors", history=new Map();
  let busy=false, loaded=false, rows=[];
  async function ask(path="", payload){
    const r=await fetch(api+path,payload===undefined?{cache:"no-store"}:
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    let data;
    try {data=await r.json();} catch {throw Error("Tutor route unavailable. Restart From Zero after saving any work.");}
    if(!r.ok) throw Error(data.error||"Tutor request failed.");
    return data;
  }
  function lastReply(){
    return (history.get(el("tutor-selection").value)||[]).findLast(turn=>turn.role==="assistant"&&turn.content)?.content;
  }
  function controls(){
    const ready=!!el("tutor-selection").value&&!busy;
    el("tutor-read").disabled=!lastReply();
    el("tutor-selection").disabled=busy||el("tutor-selection").options.length<=1;
    el("tutor-refresh").disabled=busy;
    for(const id of ["tutor-send","tutor-compare","tutor-generate"])el(id).disabled=!ready;
    el("tutor-save-button").disabled=busy||!rows.length||!el("tutor-reviewed").checked;
    el("tutor-add").disabled=busy||rows.length>=8;
  }
  function log(){
    const turns=history.get(el("tutor-selection").value)||[];
    el("tutor-history").replaceChildren(...turns.map(turn=>{
      const row=document.createElement("p");
      const who=document.createElement("strong");
      who.textContent=(turn.label||(turn.role==="user"?"You":"Tutor"))+": ";
      row.append(who,document.createTextNode(turn.content||"[No reply]"));
      return row;
    }));
  }
  async function refresh(){
    if (busy) return;
    busy=true;controls();
    const selector=el("tutor-selection"), chosen=selector.value;
    selector.replaceChildren(new Option("Choose a tutor",""));
    el("tutor-status").textContent="Checking local Ollama.";
    try{
      const data=await ask();
      for(const [kind,label,items] of [["agent","NOVA Village agents",data.agents],["model","Installed Ollama models",data.models]]){
        if(!items.length) continue;
        const group=document.createElement("optgroup");group.label=label;
        for(const item of items){
          group.append(kind==="agent"?new Option(item.name+" ("+item.model+")","agent:"+item.id):new Option(item,"model:"+item));
        }
        selector.append(group);
      }
      if([...selector.options].some(o=>o.value===chosen)) selector.value=chosen;
      el("tutor-status").textContent=selector.options.length>1?"Tutors run through local Ollama.":"No installed Ollama models found.";
    }catch (error) {el("tutor-status").textContent=error.message;}
    finally{loaded=true;busy=false;controls();log();}
  }
  function editRows(){
    const list=el("tutor-pairs");
    list.replaceChildren(...rows.map((pair,i)=>{
      const row=document.createElement("fieldset");
      const legend=document.createElement("legend");
      legend.textContent="Example "+(i+1);
      row.append(legend);
      for(const [key,label,max] of [["user","User prompt",140],["reply","NOVA reply",240]]){
        const caption=document.createElement("label");
        caption.textContent=label+" ";
        const input=document.createElement("input");
        input.type="text";input.maxLength=max;input.required=true;input.value=pair[key];
        input.addEventListener("input",()=>{pair[key]=input.value;el("tutor-reviewed").checked=false;controls();});
        caption.append(input);row.append(caption);
      }
      const remove=document.createElement("button");
      remove.type="button";remove.textContent="Remove pair";
      remove.onclick=()=>{rows.splice(i,1);el("tutor-reviewed").checked=false;editRows();};
      row.append(remove);
      return row;
    }));
    controls();
  }
  async function chat(compare=false){
    const selected=el("tutor-selection").value,input=el("tutor-message"), message=input.value.trim();
    if (!selected||!message||busy) return;
    busy=true;controls();
    const turns=history.get(selected)||[];
    el("tutor-status").textContent=compare?"Asking NOVA and then the tutor…":"Tutor is replying…";
    try{
      const data=await ask(compare?"/compare":"/chat",compare?{selected,message:message.slice(0,100)}:
        {selected,message,history:turns.filter(t=>!t.label).slice(-8).map(t=>({role:t.role,content:t.content.slice(0,700)}))});
      if(compare){
        turns.push({role:"user",label:"You asked NOVA",content:message.slice(0,100)},
          {role:"assistant",label:"From Zero replied",content:data.nova_reply},
          {role:"assistant",label:"Tutor feedback",content:data.tutor_reply});
      }else turns.push({role:"user",content:message},{role:"assistant",content:data.reply});
      if(turns.length>36)turns.splice(0,turns.length-36);
      history.set(selected,turns);
      input.value="";
      log();
      el("tutor-status").textContent=compare?"Comparison complete. No training ran.":"Tutor replied.";
    }catch(error){el("tutor-status").textContent=error.message;}
    finally{busy=false;controls();}
  }
  el("tutor-chat").onsubmit=e=>{e.preventDefault();void chat();};
  el("tutor-compare").onclick=()=>chat(true);
  el("tutor-read").onclick=()=>{
    const words=lastReply(), synth=window.speechSynthesis;
    if(!words)return;
    if(!synth||!window.SpeechSynthesisUtterance){
      el("tutor-status").textContent="Read-aloud is unavailable in this browser.";
      return;
    }
    const voice=synth.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith("en"));
    if(!voice){
      el("tutor-status").textContent="No local English voice is available. No cloud voice was used.";
      return;
    }
    const utterance=new SpeechSynthesisUtterance(words);
    utterance.voice=voice;
    utterance.lang=voice.lang;
    utterance.onerror=()=>{el("tutor-status").textContent="The local voice could not read that reply.";};
    synth.cancel();
    synth.speak(utterance);
  };
  el("tutor-selection").onchange=()=>{log();controls();};
  el("tutor-refresh").onclick=refresh;
  el("tutor-add").onclick=()=>{if(rows.length<8){rows.push({user:"",reply:""});el("tutor-reviewed").checked=false;editRows();}};
  el("tutor-reviewed").onchange=controls;
  el("tutor-draft").onsubmit=async e=>{
    e.preventDefault();
    if(busy||!el("tutor-selection").value) return;
    if(rows.some(pair=>pair.user||pair.reply) && !confirm("Replace the unsaved examples with a new draft?"))return;
    busy=true;controls();
    el("tutor-lesson-status").textContent="Drafting examples locally.";
    try{
      const topic=el("tutor-topic").value.trim();
      const data=await ask("/draft",{selected:el("tutor-selection").value,topic});
      rows=data.pairs;
      el("tutor-title").value=topic.replace(/[^\u0020-\u007e]/g,"").slice(0,70)||"Tutor lesson";
      el("tutor-reviewed").checked=false;editRows();
      el("tutor-lesson-status").textContent="Draft ready. Edit or remove any examples before saving.";
    }catch(error){el("tutor-lesson-status").textContent=error.message;}
    finally{busy=false;controls();}
  };
  el("tutor-save").onsubmit=async e=>{
    e.preventDefault();
    if(busy||!el("tutor-reviewed").checked||!rows.length)return;
    busy=true;controls();
    try{
      const data=await ask("/save",{title:el("tutor-title").value,pairs:rows,reviewed:true});
      el("tutor-reviewed").checked=false;
      el("tutor-lesson-status").textContent="Saved "+data.filename+" to NOVA Academy’s Conversation Library. No training ran.";
      document.dispatchEvent(new Event("nova-conversation-saved"));
    }catch(error){el("tutor-lesson-status").textContent=error.message;}
    finally{busy=false;controls();}
  };
  document.querySelectorAll('[data-tab="tutors"]').forEach(link=>link.addEventListener("click",()=>{if(!loaded)refresh();}));
  if(location.hash==="#tutors")refresh();
  controls();
})();
