import * as THREE from './vendor/three.module.js';
import {SIZE} from './world.js';
const PARENTS=new Set(['http://127.0.0.1:8765','http://localhost:8765']);
const MAX=6,TASK_LEN=400;
const SAVE='lbw-society-agents-v1';
const SPAWNS=[[3,5],[-4,3],[6,-4],[-7,-4],[2,9],[-3,10]];
const DIRS={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
const RESOURCE=new Set(['log','dirt','sand','leaves','stone','coal_ore','snow']);
const TOOLS={wooden_sword:'Wooden Sword',wooden_axe:'Wooden Axe'};
const resourceOf=t=>t==='grass'?'dirt':t;
const nonSolid=t=>!t||t==='water'||t==='torch';
const cube=new THREE.BoxGeometry(1,1,1);
function createVillager(color,monster=false){
 const g=new THREE.Group(),shade=new THREE.MeshLambertMaterial({color}),skin=new THREE.MeshLambertMaterial({color:monster?0x597a57:0xc69068}),boots=new THREE.MeshLambertMaterial({color:0x323e51}),face=new THREE.MeshLambertMaterial({color:monster?0xff703f:0x1f2630});
 const box=(material,sx,sy,sz,x,y,z)=>{const mesh=new THREE.Mesh(cube,material);mesh.scale.set(sx,sy,sz);mesh.position.set(x,y,z);g.add(mesh);return mesh;};
 box(shade,.51,.60,.33,0,.88,0);box(skin,.40,.42,.37,0,1.37,0);
 for(const a of [-1,1]){box(shade,.17,.48,.23,a*.33,.89,0);box(boots,.20,.58,.25,a*.125,.3,0);box(face,.052,.045,.013,a*.095,1.42,-.192);}
 return g;
}
function read(){try{return JSON.parse(localStorage.getItem(SAVE))||{};}catch{return {};}}
export function setupSociety({scene,world,camera,player,onTerrainEdit}){
 if(window===window.parent||new URLSearchParams(location.search).get('mode')!=='society')return null;
 document.body.classList.add('society-spectator');
 const panel=document.querySelector('#society-spectator'),mode=panel.querySelector('#society-watch-mode'),roster=panel.querySelector('#society-watch-agent'),status=panel.querySelector('#society-watch-status');
 let host=null,follow='',running=false,selectedPoint=null,azimuth=.7,followDist=7,saveTimer=0;
 const villagers=new Map(),members=Object.assign(Object.create(null),read()),target=new THREE.Vector3();
 const keySet=new Set();
 let elapsed=0,night=false;const monsters=[];
 const clamp=(n,fallback)=>Number.isFinite(n)?Math.max(0,Math.min(10,n)):fallback;
 function stored(a){return {x:a.x,y:a.y,z:a.z,inventory:a.inventory,hunger:a.hunger,health:a.health};}
 function reply(value){if(host)window.parent.postMessage(value,host);}
 function save(){
  for(const a of villagers.values())members[a.id]=stored(a);
  try{localStorage.setItem(SAVE,JSON.stringify(Object.fromEntries(Object.entries(members).slice(-64))));}catch{}
 }
 addEventListener('pagehide',save);
 function stand(x,z,from){
  if(x< -SIZE/2+1||x>SIZE/2-2||z< -SIZE/2+1||z>SIZE/2-2)return null;
  for(let y=Math.min(38,Math.floor(from)+1);y>=Math.max(1,Math.floor(from)-3);y--){
   const [feet,head,floor]=[world.get(x,y,z),world.get(x,y+1,z),world.get(x,y-1,z)];
   if(nonSolid(feet)&&nonSolid(head)&&!nonSolid(floor)&&feet!=='water')return y;
  }
  return null;
 }
 function refresh(){
  const old=roster.value;
  roster.replaceChildren(...[...villagers.values()].map(a=>new Option(a.name,a.id)));
  if(villagers.has(old))roster.value=old;
  follow=roster.value;
  panel.querySelector('#society-watch-empty').hidden=!!villagers.size;
 }
 function addAgent(raw,i){
  const [sx,sz]=SPAWNS[i],old=Object.hasOwn(members,raw.id)?members[raw.id]:null;
  let x=old&&Number.isInteger(old.x)?old.x:sx,z=old&&Number.isInteger(old.z)?old.z:sz;
  let y=stand(x,z,old&&Number.isInteger(old.y)?old.y:world.ground(x,z)+1);
  if(y===null){x=sx;z=sz;y=stand(x,z,world.ground(x,z)+1)??world.ground(x,z)+1;}
  const object=createVillager([0x528bb8,0xd08352,0x8e79ad,0x63a789,0xbc6774,0xc9a242][i]);scene.add(object);object.position.set(x+.5,y,z+.5);
  const inv=Object.create(null);
  for(const t of [...RESOURCE,...Object.keys(TOOLS),'planks'])if(Number.isInteger(old?.inventory?.[t])&&old.inventory[t]>0)inv[t]=Math.min(64,old.inventory[t]);
  inv.berries=Number.isInteger(old?.inventory?.berries)?Math.max(0,Math.min(64,old.inventory.berries)):2;
  return {hunger:clamp(old?.hunger,10),health:clamp(old?.health,10)||1,foodTime:0,damageAt:0,forageAt:0,recentActions:[],currentAction:null,id:raw.id,name:raw.name,model:raw.model,object,x,y,z,inventory:inv,task:'',taskId:null,generation:0,pending:false,readyAt:0,move:null,previous:'Spawned in the world.'};
 }
 function configure(payload){
  if(!Array.isArray(payload.agents))return;
  const list=payload.agents.slice(0,MAX).filter(a=>a&&typeof a.id==='string'&&/^[A-Za-z0-9:_-]{1,80}$/.test(a.id)&&typeof a.name==='string'&&a.name.length<=80);
  const ids=new Set(list.map(x=>x.id));
  for(const [id,a] of villagers)if(!ids.has(id)){members[id]=stored(a);scene.remove(a.object);villagers.delete(id);}
  list.forEach((info,i)=>{const a=villagers.get(info.id);if(a){a.name=info.name;a.model=info.model;}else villagers.set(info.id,addAgent(info,i));});
  if(running&&payload.running!==true)for(const a of villagers.values()){a.generation++;a.pending=false;a.currentAction=null;a.move=null;a.object.position.set(a.x+.5,a.y,a.z+.5);}
  running=payload.running===true;refresh();
  if(payload.followId===null){mode.value='free';selectedPoint=null;}
  else if(typeof payload.followId==='string'&&villagers.has(payload.followId)){follow=payload.followId;roster.value=follow;mode.value='follow';}
 }
 function candidates(a,type){
  const rows=[];
  for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++)for(let dy=-1;dy<=2;dy++){
   if(Math.abs(dx)+Math.abs(dz)>2)continue;
   const x=a.x+dx,y=a.y+dy,z=a.z+dz,t=resourceOf(world.get(x,y,z));
   if(!RESOURCE.has(t)||(type&&type!==t)||[...villagers.values()].some(v=>v.x===x&&v.z===z&&y<=v.y&&y>=v.y-1))continue;
   if(![[1,0,0],[-1,0,0],[0,1,0],[0,0,1],[0,0,-1]].some(([X,Y,Z])=>nonSolid(world.get(x+X,y+Y,z+Z))))continue;
   rows.push({x,y,z,block:t,d:Math.abs(dx)+Math.abs(dz)+Math.abs(dy)});
  }
  return rows.sort((a,b)=>a.d-b.d).slice(0,12);
 }
 function spaces(a){
  const result={};for(const [name,[x,z]] of Object.entries(DIRS)){const X=a.x+x,Z=a.z+z;const y=stand(X,Z,a.y);if(y!==null)result[name]={x:X,y,z:Z};}
  return result;
 }
 function nearbyMonsters(a){
  return monsters.map(m=>{
   const dx=m.x-(a.x+.5),dz=m.z-(a.z+.5);
   return {distance:Math.round(Math.hypot(dx,dz)*10)/10,direction:Math.abs(dx)>Math.abs(dz)?(dx<0?'west':'east'):(dz<0?'north':'south')};
  }).filter(m=>m.distance<=14).sort((a,b)=>a.distance-b.distance);
 }
 function localTactics(a){
  const exits=spaces(a),closest=(x,z)=>monsters.reduce((min,m)=>Math.min(min,Math.hypot(x+.5-m.x,z+.5-m.z)),99);
  const now=closest(a.x,a.z);
  const saferExits=now<14?Object.entries(exits).map(([direction,p])=>({direction,distance:Math.round(closest(p.x,p.z)*10)/10})).filter(entry=>entry.distance>now+.15).sort((a,b)=>b.distance-a.distance).slice(0,4):[];
  const reachableResources=[...new Set(candidates(a).map(row=>row.block))];
  return {saferExits,reachableResources,canForage:elapsed>=a.forageAt&&reachableResources.some(t=>t==='dirt'||t==='leaves')};
 }
 function taskGoal(text,a){
  const t=text.toLowerCase(),goal=(kind,extras={})=>({kind,...extras});
  const amount=Math.min(32,Math.max(1,Number(t.match(/\b(\d{1,2})\s+(?:logs?|wood|dirt|sand|stone|berries|snow)/)?.[1])||1));
  if(/\b(wait|stop|stay|hold position|stand still)\b/.test(t))return goal('wait');
  if(/\b(eat|feed|have a snack)\b/.test(t))return goal('eat');
  if(/\b(get|make|craft|collect|gather|produce)\b/.test(t)&&/\bplanks?\b/.test(t)){
   const words={a:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
   const raw=t.match(/\b(\d{1,2}|a|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:oak|wooden|wood)\s+)?planks?\b/)?.[1];
   const count=Math.max(1,Math.min(64,words[raw]||Number(raw)||4));
   const existing=a.inventory.planks||0;
   return goal('planks',{target:existing+count});
  }

  if(/\b(defend|fight|monster)\b/.test(t))return goal('defend');
  if(/\b(craft|make|build)\b/.test(t)&&/\b(sword|axe)\b/.test(t))return goal('tool',{tool:t.includes('sword')?'wooden_sword':'wooden_axe'});
  if(/\b(gather|collect|mine|chop|get|find|forage)\b/.test(t)){
   const resource=/\b(logs?|wood|tree|trees)\b/.test(t)?'log':/\b(berries|berry|food|forage)\b/.test(t)?'berries':/\b(dirt|sand|stone|snow|leaves)\b/.exec(t)?.[1];
   if(resource)return goal('stock',{resource,target:(a.inventory[resource]||0)+amount});
  }
  const compass=/\b(north|south|east|west)\b/.exec(t)?.[1];
  if(compass&&/\b(move|go|walk|head)\b/.test(t))return goal('move',{direction:compass,steps:Math.min(20,Number(t.match(/\b(\d{1,2})\s+blocks?/)?.[1])||1)});
  return null;
 }
 function routeTo(a,resource){
  const ready=spot=>{
   if(resource!=='log')return candidates(spot,resource==='berries'?null:resource).some(r=>resource!=='berries'||r.block==='dirt'||r.block==='leaves');
   // Wood is common but sparse around spawn: don't materialize and sort all nearby item types for every route node.
   for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++)for(let dy=-1;dy<=2;dy++){
    if(Math.abs(dx)+Math.abs(dz)>2)continue;
    const x=spot.x+dx,y=spot.y+dy,z=spot.z+dz;
    if(world.get(x,y,z)!=='log')continue;
    if([...villagers.values()].some(v=>v.x===x&&v.z===z&&y<=v.y&&y>=v.y-1))continue;
    if([[1,0,0],[-1,0,0],[0,1,0],[0,0,1],[0,0,-1]].some(([X,Y,Z])=>nonSolid(world.get(x+X,y+Y,z+Z))))return true;
   }
   return false;
  };
  if(ready(a))return {type:resource==='berries'?'forage':'gather',...(resource==='berries'?{}:{block:resource})};
  const frontier=[{x:a.x,y:a.y,z:a.z,first:null,depth:0}],seen=new Set([a.x+','+a.y+','+a.z]);
  const depth=resource==='log'?20:8,limit=resource==='log'?640:96;
  // Limit search work per model turn. Every edge is checked by the same movement code used at execution.
  for(let j=0;j<frontier.length&&j<limit;j++){
   const n=frontier[j];if(n.depth>=depth)continue;
   for(const [direction,[dx,dz]] of Object.entries(DIRS)){
    const x=n.x+dx,z=n.z+dz;
    const y=stand(x,z,n.y);if(y===null)continue;const k=x+','+y+','+z;if(seen.has(k))continue;
    seen.add(k);const v={x,y,z,first:n.first||direction,depth:n.depth+1};
    if(ready(v))return {type:'move',direction:v.first};
    frontier.push(v);
   }
  }
  return {type:'wait'};
 }
 function plan(a){
  const g=a.goal,wait=(goal,reason)=>({goal,reason,action:{type:'wait'}}),out=(goal,reason,action)=>({goal,reason,action});
  const stock=(r,n)=>{const action=routeTo(a,r);return out('Collect '+n+' '+r,action.type==='wait'?(r==='log'?'No reachable tree in the 20-step search area. Try a different location.':'No reachable resource in the eight-step search area.'):'Shortest checked next action toward the resource.',action);};
  const nearby=nearbyMonsters(a)[0];
  if(g?.kind==='wait')return wait('User asked to hold position','Do not walk until given a different task.');
  if(g?.kind==='move')return g.steps>0&&spaces(a)[g.direction]?out('Move '+g.direction,'User-directed safe next step.',{type:'move',direction:g.direction}):wait(g.steps<=0?'User task completed':'User direction blocked','Stay put for the next task.');
  if(g?.kind==='stock')return (a.inventory[g.resource]||0)>=g.target?wait('User task completed','Requested inventory target reached.'):stock(g.resource,g.target);
  if(g?.kind==='planks'){
   const existing=a.inventory.planks||0;
   if(existing>=g.target)return wait('User task completed','Requested planks crafted.');
   if(existing>60)return wait('Plank stack is full','No room for a batch of four planks.');
   if((a.inventory.log||0)>=1)return out('Craft planks','Convert one log into four planks.',{type:'craft_planks'});
   return stock('log',1);
  }
  if(g?.kind==='eat')return g.done||a.hunger>=10?wait('User task completed','No further food needed.'):a.inventory.berries?out('Eat','User asked to eat.',{type:'eat'}):stock('berries',1);
  if(g?.kind==='tool')return a.inventory[g.tool]?wait('User task completed','Tool is crafted.'):(a.inventory.log||0)>=2?out('Craft '+g.tool,'Materials available.',{type:'craft_tool',tool:g.tool}):stock('log',2);
  if(g?.kind==='defend')return nearby?.distance<2?out('Defend','Monster within reach.',{type:'defend'}):wait('Guard this spot','No monster within reach.');
  if(nearby?.distance<2)return out('Defend','Monster within reach.',{type:'defend'});
  if(a.hunger<=6&&a.inventory.berries)return out('Eat','Hunger low.',{type:'eat'});
  if(a.inventory.berries<2&&elapsed>=a.forageAt)return stock('berries',2);
  if((a.inventory.log||0)<4)return stock('log',4);
  if(!a.inventory.wooden_axe)return out('Craft wooden axe','Stocked logs improve wood gathering.',{type:'craft_tool',tool:'wooden_axe'});
  if(!a.inventory.wooden_sword)return out('Craft wooden sword','Stocked logs improve night defense.',{type:'craft_tool',tool:'wooden_sword'});
  return wait('Supplies stocked','Stay ready for hunger, monsters or a human task.');
 }
 function observe(a){
  a.pending=true;a.generation++;a.requestedAt=elapsed;const next=plan(a);next.locked=!!a.goal;a.planGoal=next.goal;a.planReason=next.reason;
  reply({kind:'lbw-observation',id:a.id,generation:a.generation,taskId:a.taskId,observation:{position:{x:a.x,y:a.y,z:a.z},biome:world.biome(a.x,a.z),nearby:candidates(a).map(({d,...r})=>r),exits:spaces(a),inventory:a.inventory,hunger:a.hunger,health:a.health,night,monsters:nearbyMonsters(a),plan:next,tactics:localTactics(a),recentActions:a.recentActions.slice(),task:a.task,previous:a.previous}});
 }
 function complete(a,result,cooldown=1.25){
  if(a.currentAction){a.recentActions.push({action:a.currentAction,result});if(a.recentActions.length>6)a.recentActions.shift();a.currentAction=null;}
  a.pending=false;a.previous=result;a.lastResult=result;a.readyAt=elapsed+cooldown;
  reply({kind:'lbw-result',id:a.id,generation:a.generation,taskId:a.taskId,result});
 }
 function action(a,message){
  if(!running||!a.pending||message.generation!==a.generation||(message.taskId??null)!==a.taskId)return;
  a.pending=false;
  const proposed=a.goal?plan(a):null;
  const input=proposed?proposed.action:message.action;
  if(proposed?.action.type==='wait'&&proposed.reason.startsWith('No reachable')){complete(a,proposed.reason,5);return;}
  if(!input||typeof input.type!=='string'){complete(a,'No valid action.');return;}
  if(['move','gather','eat','forage','defend','wait','craft_tool','craft_planks'].includes(input.type)){
   a.currentAction={type:input.type};
   if(input.type==='move'&&Object.hasOwn(DIRS,input.direction))a.currentAction.direction=input.direction;
   if(input.type==='gather'&&RESOURCE.has(input.block))a.currentAction.block=input.block;
   if(input.type==='craft_tool'&&Object.hasOwn(TOOLS,input.tool))a.currentAction.tool=input.tool;
  }

  if(input.type==='eat'){
   if(!a.inventory.berries){complete(a,'No berries. Forage for food first.');return;}
   if(a.hunger>=10){complete(a,'Hunger is already full.');return;}
   a.inventory.berries--;if(a.goal?.kind==='eat')a.goal.done=true;a.hunger=Math.min(10,a.hunger+4);if(a.hunger>=7)a.health=Math.min(10,a.health+1);
   save();complete(a,'Ate berries. Hunger '+a.hunger+'/10.');return;
  }
  if(input.type==='forage'){
   if(elapsed<a.forageAt){complete(a,'Wait before foraging again.');return;}
   const found=candidates(a).some(x=>x.block==='dirt'||x.block==='leaves');
   if(!found){complete(a,'Find grass or leaves to forage.');return;}
   if(a.inventory.berries>=64){complete(a,'Berry stack is full.');return;}
   a.inventory.berries++;a.forageAt=elapsed+8;save();complete(a,'Foraged one berry.');return;
  }
  if(input.type==='craft_planks'){
   const existing=a.inventory.planks||0;
   if(!(a.inventory.log>0)){complete(a,'One log is required to craft planks.');return;}
   if(existing>60){complete(a,'No room for four planks.');return;}
   a.inventory.log--;a.inventory.planks=existing+4;save();complete(a,'Crafted 4 planks from one log.');return;
  }
  if(input.type==='craft_tool'&&Object.hasOwn(TOOLS,input.tool)){
   if(a.inventory[input.tool]){complete(a,'Already owns '+TOOLS[input.tool]+'.');return;}
   if((a.inventory.log||0)<2){complete(a,'Gather two logs to craft a wooden tool.');return;}
   a.inventory.log-=2;a.inventory[input.tool]=1;save();complete(a,'Crafted '+TOOLS[input.tool]+'.');return;
  }
  if(input.type==='defend'){
   const i=monsters.findIndex(m=>Math.hypot(a.x+.5-m.x,a.z+.5-m.z)<2);
   if(i<0){complete(a,'No monster within reach.');return;}
   const m=monsters[i];m.hp-=a.inventory.wooden_sword?2:1;if(m.hp<=0){removeMonster(i);complete(a,'Drove away a night monster.');}else complete(a,'Pushed back a night monster.');
   m.x+=Math.sign(m.x-(a.x+.5))*.7;m.z+=Math.sign(m.z-(a.z+.5))*.7;return;
  }
  if(input.type==='wait'){complete(a,'Waited.');return;}
  if(input.type==='move'&&Object.hasOwn(DIRS,input.direction)){
   const dest=spaces(a)[input.direction];
   if(!dest){complete(a,'That direction is blocked.');return;}
   a.move={dest,progress:0,direction:input.direction};return;
  }
  if(input.type==='gather'&&RESOURCE.has(input.block)){
   const found=candidates(a,input.block)[0];if(!found){complete(a,'That block is not reachable nearby.');return;}
   const item=found.block;if((a.inventory[item]||0)>=64){complete(a,'That resource stack is full.');return;}
   const t=resourceOf(world.get(found.x,found.y,found.z));
   if(t!==found.block){complete(a,'The block is already gone.');return;}
   onTerrainEdit(found.x,found.y,found.z,null);
   if(world.get(found.x,found.y,found.z)){complete(a,'The block did not change.');return;}
   a.inventory[item]=(a.inventory[item]||0)+1;save();complete(a,'Gathered '+item+'.',item==='log'&&a.inventory.wooden_axe ? .4 : 1.25);return;
  }
  complete(a,'Unsupported game action.');
 }
 addEventListener('message',event=>{
  if(event.source!==window.parent||!PARENTS.has(event.origin))return;
  if(host&&event.origin!==host)return;
  const p=event.data;if(!p||typeof p.kind!=='string')return;
  if(p.kind==='lbw-config'){host=event.origin;configure(p);return;}
  if(!host)return;const a=villagers.get(p.id);
  if(p.kind==='lbw-state-request'){
   if(typeof p.id!=='string'||!/^[A-Za-z0-9:_-]{1,80}$/.test(p.id)||typeof p.requestId!=='string'||!/^[A-Za-z0-9:_-]{1,100}$/.test(p.requestId))return;
   const state=a?{position:{x:a.x,y:a.y,z:a.z},goal:a.planGoal||null,task:a.task||null,health:a.health,hunger:a.hunger,
     inventory:Object.fromEntries(Object.entries(a.inventory).filter(([,n])=>Number.isInteger(n)&&n>0&&n<=64).slice(0,20)),
     lastResult:a.lastResult||null,running,biome:world.biome(a.x,a.z),night}:null;
   reply({kind:'lbw-state',id:p.id,requestId:p.requestId,state});return;
  }
  if(!a)return;
  if(p.kind==='lbw-task'&&typeof p.text==='string'&&typeof p.taskId==='string'&&p.taskId.length<=100){
   a.generation++;a.pending=false;a.currentAction=null;a.move=null;a.object.position.set(a.x+.5,a.y,a.z+.5);
   a.task=p.text.trim().slice(0,TASK_LEN);a.planGoal=null;a.planReason=null;a.goal=taskGoal(a.task,a);a.taskId=p.taskId;a.readyAt=0;
   a.previous='New human task. Previous action cancelled.';
   if(running)observe(a);
  }else if(p.kind==='lbw-action')action(a,p);
 });
 const announce=()=>{for(const origin of PARENTS)window.parent.postMessage({kind:'lbw-ready'},origin);};
 announce();let retry=0;const timer=setInterval(()=>{if(host||++retry>8){clearInterval(timer);return;}announce();},1500);
 roster.onchange=()=>{follow=roster.value;mode.value='follow';};
 mode.onchange=()=>{selectedPoint=null;};
 addEventListener('keydown',e=>{if(!['INPUT','TEXTAREA','SELECT','BUTTON'].includes(document.activeElement?.tagName)&&['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','Equal','Minus'].includes(e.code)){keySet.add(e.code);e.preventDefault();}});
 addEventListener('keyup',e=>keySet.delete(e.code));addEventListener('blur',()=>keySet.clear());
 panel.querySelector('#society-focus').onclick=()=>{document.activeElement.blur();document.querySelector('#game').focus();};
 let spawnAt=0;
 function removeMonster(i){const {object}=monsters.splice(i,1)[0];scene.remove(object);for(const m of new Set(object.children.map(child=>child.material)))m.dispose();}
 function healthHit(a){
  if(elapsed<a.damageAt)return;
  a.damageAt=elapsed+3;a.health=Math.max(0,a.health-1);
  if(a.health>0)return;
  a.generation++;a.pending=false;a.move=null;a.readyAt=elapsed+.8;
  a.x=3;a.z=5;a.y=world.ground(3,5)+1;a.object.position.set(3.5,a.y,5.5);
  a.hunger=5;a.health=10;a.previous='Fainted and respawned in the clearing.';save();
 }
 function threats(dt){
  if(!night){while(monsters.length)removeMonster(monsters.length-1);return;}
  if(monsters.length<Math.min(3,villagers.size)&&elapsed>=spawnAt){
   spawnAt=elapsed+4;
   const a=[...villagers.values()][monsters.length%villagers.size];
   if(a)for(const [dx,dz] of [[4,2],[-4,2],[2,-4],[0,5]]){
    const x=a.x+dx,z=a.z+dz,y=stand(x,z,world.ground(x,z)+1);
    if(y===null)continue;
    const object=createVillager(0x394668,true);object.position.set(x+.5,y,z+.5);scene.add(object);monsters.push({x:x+.5,z:z+.5,y,object,hp:2});break;
   }
  }
  for(const m of monsters){
   let a=null,best=27;
   for(const v of villagers.values()){const d=Math.hypot(v.x+.5-m.x,v.z+.5-m.z);if(d<best){a=v;best=d;}}
   if(!a)continue;
   if(best<=1.4){if(Math.abs(a.y-m.y)<=1)healthHit(a);continue;}
   const dx=a.x+.5-m.x,dz=a.z+.5-m.z,scale=Math.min(.9*dt,best)/best;
   for(const [x,z] of [[m.x+dx*scale,m.z+dz*scale],[m.x+dx*scale,m.z],[m.x,m.z+dz*scale]]){
    const y=stand(Math.floor(x),Math.floor(z),m.y);if(y===null)continue;m.x=x;m.z=z;m.y=y;break;
   }
   m.object.position.set(m.x,m.y,m.z);m.object.rotation.y=Math.atan2(-dx,-dz);
  }
 }
 return {isRunning:()=>running,tick(dt,isNight=false){
  night=isNight;elapsed+=dt;if(running)threats(dt);saveTimer+=dt;if(saveTimer>8){save();saveTimer=0;}
  if(running)for(const a of villagers.values()){
   a.foodTime+=dt*(a.move?1.6:1);if(a.foodTime>=22){a.foodTime-=22;a.hunger=Math.max(0,a.hunger-1);}if(a.hunger===0)healthHit(a);
   if(a.move){
    const m=a.move;m.progress+=dt/.38;
    const t=Math.min(1,m.progress);
    a.object.position.set(a.x+.5+(m.dest.x-a.x)*t,a.y+(m.dest.y-a.y)*t,a.z+.5+(m.dest.z-a.z)*t);
    a.object.rotation.y={north:0,east:-Math.PI/2,south:Math.PI,west:Math.PI/2}[m.direction];
    if(t>=1){const y=stand(m.dest.x,m.dest.z,a.y);a.move=null;if(y===m.dest.y){Object.assign(a,m.dest);if(a.goal?.kind==='move'&&a.goal.direction===m.direction)a.goal.steps--;save();complete(a,'Moved '+m.direction+'.');}else{a.object.position.set(a.x+.5,a.y,a.z+.5);complete(a,'Movement stopped; destination changed.');}}
   }
   else if(!a.pending&&elapsed>=a.readyAt)observe(a);
  }
  const a=villagers.get(follow),d=keySet;
  if(d.has('ArrowLeft'))azimuth+=dt*1.9;if(d.has('ArrowRight'))azimuth-=dt*1.9;
  if(d.has('Equal'))followDist=Math.max(3,followDist-dt*7);if(d.has('Minus'))followDist=Math.min(22,followDist+dt*7);
  if(mode.value==='free'){
   selectedPoint??=a?a.object.position.clone():new THREE.Vector3(player.x,player.y,player.z);
   selectedPoint.x=THREE.MathUtils.clamp(selectedPoint.x+((d.has('KeyD')?1:0)-(d.has('KeyA')?1:0))*dt*14,-SIZE/2+2,SIZE/2-2);
   selectedPoint.z=THREE.MathUtils.clamp(selectedPoint.z+((d.has('KeyS')?1:0)-(d.has('KeyW')?1:0))*dt*14,-SIZE/2+2,SIZE/2-2);
   selectedPoint.y=world.ground(Math.floor(selectedPoint.x),Math.floor(selectedPoint.z))+1;
   target.copy(selectedPoint);
  }else if(a)target.copy(a.object.position);else target.set(player.x,player.y,player.z);
  world.stream(target.x,target.z);
  camera.position.set(target.x+Math.sin(azimuth)*followDist,target.y+Math.max(4,followDist*.68),target.z+Math.cos(azimuth)*followDist);camera.lookAt(target.x,target.y+.8,target.z);
  const line=a?a.name+' · '+world.biome(a.x,a.z)+' · Hunger '+a.hunger+'/10 · Health '+a.health+'/10 · Berries '+a.inventory.berries+' · '+(night?'Night · '+monsters.length+' monsters · ':'Day · ')+(a.task?'Task: '+a.task+' · ':'')+(a.planGoal?'Goal: '+a.planGoal+' · ':'')+a.previous:'Waiting for the NOVA Society roster.';
  if(status.textContent!==line)status.textContent=line;
 }};
}
