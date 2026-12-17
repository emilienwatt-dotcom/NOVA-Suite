import * as THREE from './vendor/three.module.js';
import {World,types,SIZE} from './world.js';
import {Inventory} from './inventory.js';
import {setupSociety} from './society-mode.js';
import {matchRecipe,RECIPES} from './recipes.js';
import {createItemIcon} from './item-icons.js';
import {WildernessLife,FOODS,SMELTS,FUEL_USES,COOK_SECONDS} from './survival.js';
const $=s=>document.querySelector(s), canvas=$('#game');
const scene=new THREE.Scene();scene.background=new THREE.Color(0x9bd4f4);scene.fog=new THREE.Fog(0x9bd4f4,23,41);
const camera=new THREE.PerspectiveCamera(70,innerWidth/innerHeight,.05,110);camera.rotation.order='YXZ';
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight);
const ambient=new THREE.HemisphereLight(0xd9efff,0x67734b,2.0);scene.add(ambient);const sun=new THREE.DirectionalLight(0xfff4d0,1.1);sun.position.set(30,55,20);scene.add(sun);
const world=new World(scene), inventory=new Inventory(),keys={};inventory.add('apple',3);
let selected=0,health=10,hunger=10,vy=0,onGround=false,hungerTimer=0,starveTimer=0,tipTimer=0,locked=false,tableOpen=false,mining=false,miningKey='',miningTime=0;
const player={x:.5,y:world.ground(0,0)+1,z:.5};let yaw=0,pitch=-.47;
const societyRequested=window!==window.parent&&new URLSearchParams(location.search).get('mode')==='society';
const SAVE=societyRequested?'lbw-society-world-v1':'lbw-enhanced-v1',changes=new Map(),furnaces=new Map();
const life=new WildernessLife(scene,world);
let furnaceKey=null,picked=null,grid=[],recipeHelp=false,attackTimer=0;
const tools=['pickaxe','reinforced_pickaxe','wooden_pickaxe','stone_pickaxe','wooden_sword','stone_sword','wooden_axe','stone_axe','stick','coal'];
let clock=65,fallFrom=null;
function save(){
 try{
  localStorage.setItem(SAVE,JSON.stringify({clock,player,yaw,pitch,health,hunger,selected,slots:inventory.slots,changes:[...changes],furnaces:[...furnaces],life:life.snapshot()}));
  $('#save-state').textContent='Saved on this browser';
 }catch{$('#save-state').textContent='Could not save on this browser';}
}
function restore(){
 try{
  const data=JSON.parse(localStorage.getItem(SAVE));if(!data)return false;
  if(!Array.isArray(data.changes)||!Array.isArray(data.slots)||data.slots.length!==9||!['x','y','z'].every(k=>Number.isFinite(data.player?.[k])))return false;
  for(const [key,type] of data.changes){
   if(!/^-?\d+,-?\d+,-?\d+$/.test(key)||!(type===null||types.includes(type)))continue;
   const [x,y,z]=key.split(',').map(Number);
   if(Math.abs(x)>SIZE/2||Math.abs(z)>SIZE/2||y<0||y>40)continue;
   changes.set(key,type);world.set(x,y,z,type);
  }
  inventory.slots=data.slots.map(s=>s&&[...types,...tools,...Object.keys(FOODS)].includes(s.type)&&Number.isInteger(s.count)&&s.count>=1&&s.count<=64?s:null);
  if(!hit(data.player.x,data.player.y,data.player.z))Object.assign(player,data.player);
  clock=Number.isFinite(data.clock)?data.clock:65;yaw=Number.isFinite(data.yaw)?data.yaw:0;pitch=Number.isFinite(data.pitch)?data.pitch:0;
  health=Math.max(1,Math.min(10,Number(data.health)||10));hunger=Math.max(0,Math.min(10,Number(data.hunger)||0));selected=Math.max(0,Math.min(8,Number(data.selected)||0));
  for(const [key,f] of (Array.isArray(data.furnaces)?data.furnaces:[])){
   if(typeof key!=='string'||!f||world.get(...key.split(',').map(Number))!=='furnace')continue;
   const out=Object.values(SMELTS).includes(f.out)?f.out:null, input=Object.hasOwn(SMELTS,f.input)?f.input:null;
   furnaces.set(key,{fuel:Math.min(FUEL_USES,Math.max(0,Number(f.fuel)||0)),time:input?Math.min(COOK_SECONDS,Math.max(.01,Number(f.time)||.01)):0,input,out,count:out?Math.min(64,Math.max(0,Number(f.count)||0)):0});
  }
  life.restore(data.life);world.rebuild();return true;
 }catch{return false;}
}
const daySky=new THREE.Color(0x85c7f5),nightSky=new THREE.Color(0x0b1634),duskSky=new THREE.Color(0xef9b74);
function lightWorld(dt){
 clock=(clock+dt)%420;
 const angle=clock/420*Math.PI*2, elevation=Math.sin(angle), daylight=THREE.MathUtils.smoothstep(elevation,-.16,.28);
 ambient.intensity=.32+daylight*1.52;sun.intensity=1.42*daylight;
 sun.position.set(Math.cos(angle)*45,Math.max(3,elevation*60),24);
 scene.background.copy(nightSky).lerp(daySky,daylight).lerp(duskSky,.28*Math.max(0,1-Math.abs(elevation)*6));
 scene.fog.color.copy(scene.background);
 const hour=Math.floor(6+clock/420*24)%24;
 $('#time').textContent=(daylight>.55?'Day':'Night')+' / '+String(hour).padStart(2,'0')+':00';
}
function edit(x,y,z,type){world.set(x,y,z,type);changes.set([x,y,z].join(','),type);}
const outline=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01,1.01,1.01)),new THREE.LineBasicMaterial({color:0x172a17}));scene.add(outline);outline.visible=false;
const crackPaths=[
 [[.49,.48],[.39,.32],[.32,.26],[.27,.07]],[[.49,.48],[.65,.44],[.76,.34],[.96,.28]],
 [[.49,.48],[.52,.68],[.64,.78],[.71,.97]],[[.49,.48],[.32,.56],[.20,.69],[.04,.75]],
 [[.39,.32],[.48,.23],[.51,.06]],[[.65,.44],[.72,.57],[.91,.62]],
 [[.52,.68],[.43,.77],[.39,.94]],[[.32,.56],[.20,.43],[.04,.39]],
 [[.76,.34],[.79,.15],[.89,.03]],[[.20,.69],[.19,.84],[.07,.96]]
];
const crackCanvas=document.createElement('canvas');crackCanvas.width=crackCanvas.height=64;
const crackCtx=crackCanvas.getContext('2d'),crackTexture=new THREE.CanvasTexture(crackCanvas);
crackTexture.magFilter=THREE.NearestFilter;
const crack=new THREE.Mesh(new THREE.BoxGeometry(1.003,1.003,1.003),new THREE.MeshBasicMaterial({map:crackTexture,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
crack.visible=false;scene.add(crack);let crackStage=0;
function showCracks(h,progress){
 const stage=Math.min(crackPaths.length,Math.max(1,Math.ceil(progress*crackPaths.length)));
 if(stage!==crackStage){crackStage=stage;crackCtx.clearRect(0,0,64,64);crackCtx.strokeStyle='rgba(22,19,19,.88)';crackCtx.lineWidth=2;for(const points of crackPaths.slice(0,stage)){crackCtx.beginPath();points.forEach(([x,y],i)=>i?crackCtx.lineTo(x*64,y*64):crackCtx.moveTo(x*64,y*64));crackCtx.stroke();}crackTexture.needsUpdate=true;}
 crack.position.set(h.x+.5,h.y+.5,h.z+.5);crack.visible=true;
}
const dustGeometry=new THREE.BoxGeometry(.11,.11,.11),dust=[];
const dustColors={grass:0x629647,dirt:0x936d48,stone:0x909191,log:0x815831,leaves:0x4f923e,planks:0xc58d53,table:0xb17a48,stone_bricks:0x9ca6af,timber_tiles:0xd1a16e,packed_earth:0x9a744d};
const dustMaterials=Object.fromEntries(Object.entries(dustColors).map(([k,c])=>[k,new THREE.MeshLambertMaterial({color:c})]));
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function burst(h){
 if(reducedMotion.matches)return;
 for(let i=0;i<9;i++){const mesh=new THREE.Mesh(dustGeometry,dustMaterials[h.type]||dustMaterials.stone);mesh.position.set(h.x+.5+(Math.random()-.5)*.65,h.y+.5+(Math.random()-.5)*.65,h.z+.5+(Math.random()-.5)*.65);scene.add(mesh);dust.push({mesh,life:.38+Math.random()*.18,x:(Math.random()-.5)*3.3,y:Math.random()*2.5+1,z:(Math.random()-.5)*3.3});}
}
function animateDust(dt){
 for(let i=dust.length-1;i>=0;i--){const d=dust[i];d.life-=dt;if(d.life<=0){scene.remove(d.mesh);dust.splice(i,1);continue;}d.y-=8*dt;d.mesh.position.x+=d.x*dt;d.mesh.position.y+=d.y*dt;d.mesh.position.z+=d.z*dt;d.mesh.rotation.x+=3*dt;d.mesh.scale.setScalar(Math.min(1,d.life*5));}
}
function tip(text){$('#message').textContent=text;tipTimer=4;}
const names={table:'Crafting Table',stone_bricks:'Stone Bricks',timber_tiles:'Timber Tiles',packed_earth:'Packed Earth',reinforced_pickaxe:'Reinforced Pickaxe',wooden_pickaxe:'Wooden Pickaxe',stone_pickaxe:'Stone Pickaxe',wooden_sword:'Wooden Sword',stone_sword:'Stone Sword',wooden_axe:'Wooden Axe',stone_axe:'Stone Axe',coal_ore:'Coal Ore'};
const label=t=>FOODS[t]?.name||names[t]||t.charAt(0).toUpperCase()+t.slice(1);
function canMineStone(){return ['pickaxe','reinforced_pickaxe','wooden_pickaxe','stone_pickaxe'].some(t=>inventory.count(t));}
const width=()=>tableOpen?3:2;
const amountInGrid=t=>grid.filter(s=>s===t).length;
function updateCraft(){
 const panel=$('#craft-panel');panel.hidden=!!furnaceKey;
 if(furnaceKey){showFurnace();return;}
 const n=width();
 if(grid.length!==n*n)grid=Array(n*n).fill(null);
 const cont=$('#craft-grid');cont.style.setProperty('--grid',n);
 cont.replaceChildren(...grid.map((item,i)=>{
  const b=document.createElement('button');b.type='button';b.className='grid-cell';b.textContent=item?label(item):'·';b.setAttribute('aria-label','Crafting slot '+(i+1)+(item?': '+label(item):': empty'));
  if(item)b.prepend(createItemIcon(item));
  b.onclick=()=>{
   if(grid[i])grid[i]=null;
   else if(picked&&amountInGrid(picked)<inventory.count(picked))grid[i]=picked;
   else if(picked)$('#craft-status').textContent='No more '+label(picked)+' available.';
   updateCraft();cont.children[i].focus();
  };
  return b;
 }));
 const match=matchRecipe(grid,n);
 $('#craft-result').textContent=match?match.output.count+' × '+label(match.output.item):'No recipe';if(match)$('#craft-result').prepend(createItemIcon(match.output.item));
 $('#craft-make').disabled=!match;
 $('#craft-picked').textContent=picked?'Selected ingredient: '+label(picked):'Select a stack in the backpack, then add it to the grid.';
 $('#craft-guide').hidden=!recipeHelp;
 $('#craft-guide').replaceChildren(...RECIPES.filter(r=>r.pattern.length<=n&&r.pattern.every(row=>row.length<=n)).map(r=>{
  const row=document.createElement('li');row.append(createItemIcon(r.output.item),label(r.output.item)+': ');for(const ingredient of new Set(Object.values(r.key)))row.append(createItemIcon(ingredient));row.append(' '+r.pattern.map(line=>[...line].map(c=>r.key[c]?label(r.key[c]):'empty').join(' / ')).join(' | '));return row;
 }));
}
function makeFromGrid(){
 const match=matchRecipe(grid,width());if(!match)return;
 const need={};for(const i of match.slots){const t=grid[i];need[t]=(need[t]||0)+1;}
 if(!inventory.craft(need,match.output.item,match.output.count)){$('#craft-status').textContent='Missing ingredients or no room for the output.';return;}
 grid.fill(null);$('#craft-status').textContent='Crafted '+match.output.count+' × '+label(match.output.item)+'.';ui();
}
const furnacePanel=$('#furnace-panel');
function showFurnace(){
 const f=furnaces.get(furnaceKey);
 furnacePanel.hidden=!f;
 if(!f)return;
 $('#fuel-count').textContent=f.fuel+' uses · '+inventory.count('coal')+' coal in backpack';
 $('#furnace-fuel').disabled=!inventory.count('coal')||f.fuel>0;
 $('#furnace-input').textContent=picked&&SMELTS[picked]?label(picked):'Select raw food or cobblestone.';
 $('#furnace-start').disabled=!picked||!SMELTS[picked]||!inventory.count(picked)||f.fuel<1||!!f.input||!!(f.count&&f.out!==SMELTS[picked])||f.count>=64;
 $('#furnace-output').textContent=f.count?f.count+' × '+label(f.out):'Empty';if(f.count)$('#furnace-output').prepend(createItemIcon(f.out));
 $('#furnace-take').disabled=!f.count;
 $('#furnace-progress').textContent=f.input?'Cooking '+label(f.input)+' · '+Math.ceil(f.time)+'s':'Idle';
}
function tickFurnaces(dt){
 for(const f of furnaces.values()){
  if(!f.input)continue;
  const before=Math.ceil(f.time);f.time=Math.max(0,f.time-dt);
  if(f.time===0){f.out=SMELTS[f.input];f.input=null;f.count++;if(furnaceKey)showFurnace();}
  else if(furnaceKey&&Math.ceil(f.time)!==before)showFurnace();
 }
}
$('#furnace-fuel').onclick=()=>{const f=furnaces.get(furnaceKey);if(f&&f.fuel===0&&inventory.remove('coal')){f.fuel=FUEL_USES;ui();}};
$('#furnace-start').onclick=()=>{const f=furnaces.get(furnaceKey);if(!f||f.input||!f.fuel||!picked||!SMELTS[picked]||f.count>=64||(f.count&&f.out!==SMELTS[picked])||!inventory.remove(picked))return;f.fuel--;f.input=picked;f.time=COOK_SECONDS;ui();};
$('#furnace-take').onclick=()=>{const f=furnaces.get(furnaceKey);if(!f?.count)return;if(inventory.add(f.out,f.count)){f.count=0;f.out=null;ui();}else $('#furnace-progress').textContent='Make room in your backpack first.';};
$('#craft-make').onclick=makeFromGrid;
$('#craft-clear').onclick=()=>{grid.fill(null);updateCraft();};
$('#craft-toggle-guide').onclick=()=>{recipeHelp=!recipeHelp;updateCraft();};
function ui(){
 const slots=$('#pack');slots.replaceChildren(...inventory.slots.map((item,i)=>{
  const b=document.createElement('button'),number=document.createElement('span'),name=document.createElement('strong'),qty=document.createElement('span');
  b.type='button';b.className='pack-slot';b.setAttribute('aria-pressed',String(i===selected));number.className='slot-index';number.textContent=i+1;
  name.textContent=item?label(item.type):'Empty';qty.className='slot-qty';qty.textContent=item?'×'+item.count:'–';
  b.append(number);if(item)b.append(createItemIcon(item.type));b.append(name,qty);b.addEventListener('click',()=>{selected=i;picked=item?.type||null;ui();slots.children[i].focus();});return b;
 }));
 const food=Object.keys(FOODS).find(t=>t===picked&&inventory.count(t))||Object.keys(FOODS).find(t=>inventory.count(t));$('#eat').textContent=food?'Eat '+label(food):'Eat';$('#eat').disabled=!food||hunger>=10;
 $('#stats').textContent='Health '+'♥'.repeat(Math.ceil(health))+' | Hunger '+hunger+'/10 | Apples '+inventory.count('apple')+' | Pickaxe '+(inventory.count('reinforced_pickaxe')?'reinforced':canMineStone()?'yes':'no');
 $('#inventory').innerHTML=inventory.slots.map((item,i)=>'<span class="slot '+(i===selected?'selected':'')+'">'+(i+1)+': '+(item?label(item.type):'—')+'<br>'+(item?item.count:'')+'</span>').join('');
 $('#panel-title').textContent=tableOpen?'Workbench open. All recipes are available here.':'Carry what you gather, and use a placed crafting table for advanced recipes.';
 $('#station').textContent=furnaceKey?'Furnace':tableOpen?'Crafting table':'Hand crafting';
 furnacePanel.hidden=!furnaceKey;updateCraft();
}
function solid(t){return t&&t!=='torch'&&t!=='water';}
function hit(x,y,z){if(x< -SIZE/2||x>=SIZE/2||z< -SIZE/2||z>=SIZE/2||y<0)return true;for(let X=Math.floor(x-.28);X<=Math.floor(x+.28);X++)for(let Y=Math.floor(y+.001);Y<=Math.floor(y+1.79);Y++)for(let Z=Math.floor(z-.28);Z<=Math.floor(z+.28);Z++)if(solid(world.get(X,Y,Z)))return true;return false;}
function moveAxis(axis,amount){let candidate=player[axis]+amount, p={...player,[axis]:candidate};if(!hit(p.x,p.y,p.z)){player[axis]=candidate;return true;}return false;}
function reset(){player.x=.5;player.z=.5;player.y=world.ground(0,0)+3;vy=0;health=10;hunger=10;tip('You woke up at the starting clearing. Your inventory is intact.');ui();}
function eat(){const food=Object.keys(FOODS).find(t=>t===picked&&inventory.count(t))||Object.keys(FOODS).find(t=>inventory.count(t));if(!food||hunger>=10)return;inventory.remove(food);hunger=Math.min(10,hunger+FOODS[food].hunger);tip('Ate '+label(food)+'.');ui();}
function target(){const dir=new THREE.Vector3();camera.getWorldDirection(dir);return world.ray(camera.position,dir);}
function gather(h){const key=[h.x,h.y,h.z].join(',');const f=furnaces.get(key);if(f&&(f.input||f.count)){tip('Collect the furnace contents before breaking it.');return false;}const item=({stone:'cobblestone',coal_ore:'coal'})[h.type]||h.type;if(!inventory.add(item)){tip('Backpack full. Make room, then hold to mine again.');return false;}edit(h.x,h.y,h.z,null);furnaces.delete(key);burst(h);if((h.type==='grass'||h.type==='dirt')&&Math.random()<.35&&inventory.add('cobblestone'))tip('Found a loose cobblestone!');if(h.type==='leaves'&&Math.random()<.3&&inventory.add('apple'))tip('Found an apple!');else if(h.type==='dirt')tip('Dirt added to your backpack.');world.rebuild();ui();return true;}
function placeOrUse(){const h=target();if(!h)return;if(h.type==='table'){openMenu(true);return;}if(h.type==='furnace'){const k=[h.x,h.y,h.z].join(',');if(!furnaces.has(k))furnaces.set(k,{fuel:0,input:null,time:0,out:null,count:0});openMenu(false,k);return;}if(!h.prev)return;const p=h.prev,slot=inventory.slots[selected],t=slot?.type;if(!t||(!types.includes(t)||t==='water')){tip('Select a block to place.');return;}if(p.y<0||p.y>40||p.x< -SIZE/2||p.x>=SIZE/2||p.z< -SIZE/2||p.z>=SIZE/2)return;world.set(p.x,p.y,p.z,t);if(hit(player.x,player.y,player.z)){world.set(p.x,p.y,p.z,null);tip('You cannot place a block inside yourself.');return;}edit(p.x,p.y,p.z,t);inventory.removeSlot(selected);world.rebuild();ui();}
let keyboardMode=false,lockAttempt=0;
const status=$('#control-status');
function setPlaying(playing){
 locked=playing;$('#overlay').classList.toggle('hidden',playing);
 if(!playing){Object.keys(keys).forEach(k=>keys[k]=false);mining=false;miningTime=0;$('#play').textContent='Resume';ui();}
 else{tableOpen=false;furnaceKey=null;grid=[];status.textContent='';ui();}
}
function openMenu(table=false,station=null){
 tableOpen=table;furnaceKey=station;grid=[];keyboardMode=false;
 if(document.pointerLockElement===canvas)document.exitPointerLock();
 setPlaying(false);
 $('#pack').querySelector('button')?.focus();
}
function offerKeyboard(attempt){
 if(attempt!==lockAttempt||document.pointerLockElement===canvas||keyboardMode)return;
 status.textContent='Mouse capture is unavailable. Use Play with arrow keys, or open this page in a regular Edge tab and try again.';
 $('#keyboard-play').focus();
}
$('#play').onclick=()=>{
 const attempt=++lockAttempt;
 try{
  if(!canvas.requestPointerLock){offerKeyboard(attempt);return;}
  Promise.resolve(canvas.requestPointerLock()).catch(()=>offerKeyboard(attempt));
 }catch{offerKeyboard(attempt);}
};
$('#keyboard-play').onclick=()=>{
 ++lockAttempt;keyboardMode=true;setPlaying(true);tip('Arrow keys look. Left click or F gathers; right click or R places/uses. E opens inventory.');
};
$('#eat').onclick=()=>eat();
document.addEventListener('pointerlockerror',()=>offerKeyboard(lockAttempt));
document.addEventListener('pointerlockchange',()=>{
 const active=document.pointerLockElement===canvas;
 if(active){keyboardMode=false;setPlaying(true);}
 else if(!keyboardMode)setPlaying(false);
});
window.addEventListener('blur',()=>{if(keyboardMode)openMenu();});
document.addEventListener('mousemove',e=>{if(!locked||keyboardMode)return;yaw-=e.movementX*.002;pitch=Math.max(-1.53,Math.min(1.53,pitch-e.movementY*.002));});
document.addEventListener('keydown',e=>{
 if(!locked)return;
 if(e.code==='Escape'){openMenu();return;}
 if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyE'].includes(e.code))e.preventDefault();
 keys[e.code]=true;
 if(!e.repeat){
  if(e.code==='Space'&&onGround){vy=7;onGround=false;}
  if(e.code==='KeyE'){openMenu();return;}
  if(e.code==='KeyF'&&keyboardMode){mining=true;miningTime=0;miningKey='';}
  if(e.code==='KeyR'&&keyboardMode)placeOrUse();
  if(/^Digit[1-9]$/.test(e.code)){selected=Number(e.code.slice(-1))-1;ui();}
 }
});
document.addEventListener('keyup',e=>{keys[e.code]=false;if(e.code==='KeyF'&&keyboardMode){mining=false;miningTime=0;miningKey='';}});
document.addEventListener('contextmenu',e=>{if(locked)e.preventDefault();});
document.addEventListener('mousedown',e=>{
 if(!locked||(!keyboardMode&&document.pointerLockElement!==canvas)||(keyboardMode&&e.target!==canvas))return;
 if(e.button===0&&!mining){e.preventDefault();mining=true;miningTime=0;miningKey='';}
 if(e.button===2){e.preventDefault();placeOrUse();}
},true);
document.addEventListener('mouseup',e=>{if(e.button===0){mining=false;miningTime=0;miningKey='';}},true);
window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
let last=performance.now();function frame(now){let elapsed=Math.min((now-last)/1000,1),dt=Math.min(elapsed,.05);last=now;if(spectator){lightWorld(spectator.isRunning()?dt:0);spectator.tick(dt,clock>=210);renderer.render(scene,camera);requestAnimationFrame(frame);return;}world.stream(player.x,player.z);$('#biome').textContent=world.biome(Math.floor(player.x),Math.floor(player.z));tickFurnaces(elapsed);life.tick(dt,locked,player,t=>{if(!inventory.add(t))return false;tip('Picked up '+label(t)+'.');ui();return true;});attackTimer=Math.max(0,attackTimer-elapsed);if(locked){if(keyboardMode){yaw+=((keys.ArrowLeft?1:0)-(keys.ArrowRight?1:0))*1.65*dt;pitch=Math.max(-1.53,Math.min(1.53,pitch+((keys.ArrowUp?1:0)-(keys.ArrowDown?1:0))*1.45*dt));}let f=(keys.KeyW?1:0)-(keys.KeyS?1:0),s=(keys.KeyD?1:0)-(keys.KeyA?1:0),len=Math.hypot(f,s)||1;f/=len;s/=len;const wet=world.get(Math.floor(player.x),Math.floor(player.y+.1),Math.floor(player.z))==='water';const sprint=!wet&&keys.ShiftLeft&&hunger>2&&f>0;let speed=wet?2.9:sprint?6.7:4.4;moveAxis('x',(-Math.sin(yaw)*f+Math.cos(yaw)*s)*speed*dt);moveAxis('z',(-Math.cos(yaw)*f-Math.sin(yaw)*s)*speed*dt);vy=wet?(keys.Space?2.5:Math.max(vy-4*dt,-1.3)):Math.max(vy-18*dt,-20);let oldVy=vy;if(!moveAxis('y',vy*dt)){onGround=oldVy<0;vy=0;if(onGround){const damage=Math.max(0,Math.floor((fallFrom??player.y)-player.y)-3);fallFrom=null;if(damage){health-=damage;if(health<=0)reset();else tip('That fall hurt.');ui();}}}else{onGround=false;fallFrom=Math.max(fallFrom??player.y,player.y);}if(f||s){hungerTimer+=dt*(sprint?2.5:1);if(hungerTimer>=35){hunger=Math.max(0,hunger-1);hungerTimer=0;ui();}}if(hunger===0){starveTimer+=dt;if(starveTimer>=8){health--;starveTimer=0;if(health<=0)reset();ui();}}else starveTimer=0;if(player.y<-10)reset();lightWorld(dt);}
 camera.position.set(player.x,player.y+1.62,player.z);camera.rotation.set(pitch,yaw,0);const h=target(),animal=life.target(camera,h);outline.visible=!!h&&!animal;if(animal){$('#target').textContent='Looking at: '+life.name(animal)+' (attack to gather food)';}else if(h){outline.position.set(h.x+.5,h.y+.5,h.z+.5);$('#target').textContent=`Looking at: ${h.type}${h.type==='table'?' (right-click to craft)':''}`;}else $('#target').textContent='';
 $('#progress').textContent='';crack.visible=false;if(locked&&mining&&animal){if(attackTimer===0){attackTimer=.52;const t=inventory.slots[selected]?.type;const dropped=life.attack(animal,t==='wooden_sword'||t==='stone_sword'?2:1);if(dropped)tip('Walk over the food to pick it up.');}miningTime=0;miningKey='';}else if(locked&&mining&&h){let k=`${h.x},${h.y},${h.z}`;if(k!==miningKey){miningKey=k;miningTime=0;}if((h.type==='stone'||h.type==='stone_bricks'||h.type==='coal_ore'||h.type==='cobblestone'||h.type==='furnace')&&!canMineStone()){$('#progress').textContent='Stone needs a pickaxe.';}else{let duration={grass:.65,dirt:.65,stone:1.5,log:1.4,leaves:.4,planks:1,table:1.2,stone_bricks:1.85,timber_tiles:.85,packed_earth:.9,coal_ore:1.55,cobblestone:1.55,furnace:1.7,torch:.14,sand:.55,snow:.45}[h.type];if((h.type==='stone'||h.type==='stone_bricks'||h.type==='coal_ore'||h.type==='cobblestone'||h.type==='furnace')&&inventory.count('reinforced_pickaxe'))duration*=.52;else if((h.type==='stone'||h.type==='stone_bricks'||h.type==='coal_ore'||h.type==='cobblestone'||h.type==='furnace')&&inventory.count('stone_pickaxe'))duration*=.67;const held=inventory.slots[selected]?.type;if(['log','planks','table','timber_tiles'].includes(h.type)){if(held==='wooden_axe')duration*=.62;if(held==='stone_axe')duration*=.44;}miningTime+=Math.min(elapsed,.18);showCracks(h,miningTime/duration);$('#progress').textContent=`Breaking: ${Math.min(100,Math.floor(miningTime/duration*100))}%`;if(miningTime>=duration){if(!gather(h))mining=false;crack.visible=false;miningTime=0;miningKey='';}}}else{miningTime=0;miningKey='';}if(tipTimer>0){tipTimer-=dt;if(tipTimer<=0)$('#message').textContent='';}animateDust(dt);renderer.render(scene,camera);requestAnimationFrame(frame);}
const restored=restore();const spectator=setupSociety({scene,world,camera,player,onTerrainEdit:(x,y,z,t)=>{edit(x,y,z,t);save();}});world.stream(player.x,player.z,4);lightWorld(0);ui();tip(restored?'Your saved world is ready.':'A cow grazes just ahead of spawn. Look slightly down; use a placed table for advanced recipes.');$('#save').onclick=save;window.addEventListener('pagehide',save);setInterval(()=>{if(locked)save();},15000);requestAnimationFrame(frame);
