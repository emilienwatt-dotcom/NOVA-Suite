import * as THREE from './vendor/three.module.js';
export const SIZE=352;
export const CHUNK=16;
const HALF=SIZE/2, LEGACY_HALF=56, RENDER_RADIUS=2, DATA_LIMIT=54;
const OLD_HALF=28;
export const types=['grass','dirt','stone','log','leaves','planks','table','stone_bricks','timber_tiles','packed_earth','coal_ore','cobblestone','furnace','torch','sand','water','snow'];
const key=(x,y,z)=>`${x},${y},${z}`;
function texture(kind){const c=document.createElement('canvas');c.width=c.height=16;const ctx=c.getContext('2d');const base={grassTop:'#69a84b',grassSide:'#886344',dirt:'#896344',stone:'#8e9999',log:'#80542f',logTop:'#ae8050',leaves:'#39864b',planks:'#c5965e',table:'#ac7643',tableTop:'#c69a67',stone_bricks:'#9ca6af',timber_tiles:'#d1a16e',packed_earth:'#9a744d',coal_ore:'#8e9999',cobblestone:'#879395',furnace:'#788286',furnaceFront:'#687477',torch:'#c59244',sand:'#dab87b',water:'#3678a6',snow:'#e1eef3'}[kind];ctx.fillStyle=base;ctx.fillRect(0,0,16,16);let seed=kind.split('').reduce((n,ch)=>n*31+ch.charCodeAt(0),7)>>>0;function rnd(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}for(let i=0;i<60;i++){const x=Math.floor(rnd()*16),y=Math.floor(rnd()*16);ctx.fillStyle=rnd()>.5?'rgba(255,255,255,.10)':'rgba(0,0,0,.10)';ctx.fillRect(x,y,rnd()>.7?2:1,rnd()>.7?2:1);}if(kind==='grassSide'){ctx.fillStyle='#5b9840';ctx.fillRect(0,0,16,4);for(let x=0;x<16;x+=3)ctx.fillRect(x,4,2,2);}if(kind==='log'){ctx.fillStyle='rgba(55,30,10,.25)';for(let x=1;x<16;x+=5)ctx.fillRect(x,0,1,16);}if(kind==='planks'||kind==='table'){ctx.fillStyle='rgba(70,35,10,.32)';for(let y=4;y<16;y+=5)ctx.fillRect(0,y,16,1);ctx.fillRect(7,0,1,4);ctx.fillRect(3,5,1,4);ctx.fillRect(11,10,1,5);}if(kind==='logTop'){ctx.strokeStyle='#80542f';ctx.strokeRect(2,2,12,12);ctx.strokeRect(5,5,6,6);}if(kind==='tableTop'){ctx.strokeStyle='#6c432c';ctx.lineWidth=1;ctx.strokeRect(1,1,14,14);ctx.beginPath();ctx.moveTo(6,2);ctx.lineTo(6,14);ctx.moveTo(10,2);ctx.lineTo(10,14);ctx.moveTo(2,6);ctx.lineTo(14,6);ctx.moveTo(2,10);ctx.lineTo(14,10);ctx.stroke();}if(kind==='stone_bricks'||kind==='packed_earth'){ctx.fillStyle=kind==='stone_bricks'?'#687480':'#725337';ctx.fillRect(0,7,16,1);ctx.fillRect(0,15,16,1);ctx.fillRect(7,0,1,7);ctx.fillRect(3,8,1,7);ctx.fillRect(11,8,1,7);}if(kind==='timber_tiles'){ctx.strokeStyle='#916133';ctx.strokeRect(.5,.5,7,7);ctx.strokeRect(8.5,.5,7,7);ctx.strokeRect(.5,8.5,7,7);ctx.strokeRect(8.5,8.5,7,7);}if(kind==='coal_ore'){ctx.fillStyle='#2c2e32';for(let i=0;i<8;i++)ctx.fillRect(Math.floor(rnd()*13),Math.floor(rnd()*13),2,2);}if(kind==='furnaceFront'){ctx.fillStyle='#20252a';ctx.fillRect(3,9,10,5);ctx.fillRect(5,3,6,3);}let t=new THREE.CanvasTexture(c);t.magFilter=THREE.NearestFilter;t.minFilter=THREE.NearestMipmapNearestFilter;t.colorSpace=THREE.SRGBColorSpace;return t;}
function makeMaterials(){const cache={};function m(name){return cache[name]??=new THREE.MeshLambertMaterial({map:texture(name)});}function faces(side,top,bottom){return [m(side),m(side),m(top),m(bottom),m(side),m(side)];}return {grass:faces('grassSide','grassTop','dirt'),dirt:m('dirt'),stone:m('stone'),log:faces('log','logTop','logTop'),leaves:m('leaves'),planks:m('planks'),table:faces('table','tableTop','planks'),stone_bricks:m('stone_bricks'),timber_tiles:m('timber_tiles'),packed_earth:m('packed_earth'),coal_ore:m('coal_ore'),cobblestone:m('cobblestone'),furnace:[m('furnace'),m('furnace'),m('furnace'),m('furnace'),m('furnaceFront'),m('furnaceFront')],sand:m('sand'),snow:m('snow'),water:new THREE.MeshLambertMaterial({map:texture('water'),transparent:true,opacity:.84,depthWrite:false}),torch:new THREE.MeshLambertMaterial({map:texture('torch'),emissive:0xe7a636,emissiveIntensity:.5})};}
const cx=x=>Math.floor(x/CHUNK), chunkKey=(x,z)=>x+','+z;
const inside=(x,z)=>x>=-HALF&&x<HALF&&z>=-HALF&&z<HALF;
const legacy=(x,z)=>x>=-LEGACY_HALF&&x<LEGACY_HALF&&z>=-LEGACY_HALF&&z<LEGACY_HALF;
const field=(x,z)=>Math.sin(x*.083)*.55+Math.cos(z*.071)*.37+Math.sin((x+z)*.11)*.19;
function legacyGround(x,z){const base=4+Math.floor(1.4*Math.sin(x*.19)*Math.cos(z*.16)+.7*Math.sin((x+z)*.31));const outer=Math.min(1,Math.max(0,(Math.max(Math.abs(x),Math.abs(z))-OLD_HALF)/14));return base+Math.floor(outer*(3+2.7*Math.sin(x*.08)*Math.cos(z*.085)));}
export class World {
 constructor(scene){
  this.scene=scene;this.geometry=new THREE.BoxGeometry(1,1,1);this.materials=makeMaterials();
  this.data=new Map();this.visible=new Map();this.edits=new Map();this.pending=new Set();this.desired=new Set();this.center='';this.near=[];
 }
 biome(x,z){
  if(legacy(x,z)||Math.max(Math.abs(x),Math.abs(z))<67)return 'Grasslands';
  const theta=Math.atan2(z+6*Math.sin(x*.045),x+7*Math.cos(z*.027));
  if(theta>-.62&&theta<.76)return 'Sand Dunes';
  if(theta<=-.62&&theta>-2.32)return 'Pine Forest';
  if(theta>=.76&&theta<2.27)return 'Lake Country';
  return 'Highlands';
 }
 ground(x,z){
  if(legacy(x,z))return legacyGround(x,z);
  const biome=this.biome(x,z),n=field(x,z),d=Math.max(Math.abs(x),Math.abs(z));
  const base=legacyGround(x,z),blend=Math.max(0,Math.min(1,(d-56)/20));
  const specific={'Grasslands':7+n*3,'Sand Dunes':8+n*3.3,'Pine Forest':8+n*3.7,'Lake Country':5+n*4.5,'Highlands':13+n*8}[biome];
  return Math.max(2,Math.round(base+(specific-base)*blend));
 }
 surface(x,z,h){
  const b=this.biome(x,z);
  return b==='Sand Dunes'||(b==='Lake Country'&&h<=6)?'sand':b==='Highlands'&&h>=15?'snow':'grass';
 }
 naturallyTree(x,z){
  if(!inside(x,z)||Math.abs(x)>=HALF-2||Math.abs(z)>=HALF-2||Math.hypot(x,z)<=5)return 0;
  const random=Math.abs(Math.sin(x*127.1+z*311.7)*43758.5453)%1;
  if(legacy(x,z)){
   if(x<-54||x>=54||z<-54||z>=54)return 0;
   const seam=x>=-30&&x<30&&z>=-30&&z<30&&!(x>=-26&&x<26&&z>=-26&&z<26);
   return !seam&&random<.017?3:0;
  }
  if(Math.max(Math.abs(x),Math.abs(z))<59)return 0;
  const b=this.biome(x,z),h=this.ground(x,z);
  return b==='Pine Forest'&&random<.095?5:b==='Lake Country'&&h>7&&random<.019?3:b==='Highlands'&&h<14&&random<.022?3:0;
 }
 load(ix,iz){
  const id=chunkKey(ix,iz);
  if(this.data.has(id)){const d=this.data.get(id);this.data.delete(id);this.data.set(id,d);return d;}
  const x0=ix*CHUNK,z0=iz*CHUNK,blocks=new Map();
  const owns=(x,z)=>x>=x0&&x<x0+CHUNK&&z>=z0&&z<z0+CHUNK&&inside(x,z);
  const put=(x,y,z,t)=>{if(owns(x,z))blocks.set(key(x,y,z),t);};
  for(let x=x0;x<x0+CHUNK;x++)for(let z=z0;z<z0+CHUNK;z++)if(inside(x,z)){
   const h=this.ground(x,z),surface=this.surface(x,z,h);
   for(let y=0;y<=h;y++)put(x,y,z,y===h?surface:y>=h-2?(surface==='sand'?'sand':'dirt'):y>0&&Math.abs(Math.sin(x*11.71+y*17.31+z*5.13)*14487)%1<.12?'coal_ore':'stone');
   if(this.biome(x,z)==='Lake Country'&&h<6)for(let y=h+1;y<=6;y++)put(x,y,z,'water');
  }
  // Buffer roots in neighboring chunks so canopies match on both sides of a seam.
  for(let x=x0-2;x<x0+CHUNK+2;x++)for(let z=z0-2;z<z0+CHUNK+2;z++){
   const tree=this.naturallyTree(x,z);if(!tree)continue;const h=this.ground(x,z);
   for(let y=1;y<=tree;y++)put(x,h+y,z,'log');
   for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++)for(let d=tree-1;d<=tree+1;d++){
    if(Math.abs(dx)+Math.abs(dz)+(d===tree+1?1:0)>3)continue;
    const X=x+dx,Y=h+d,Z=z+dz;
    if(!blocks.has(key(X,Y,Z)))put(X,Y,Z,'leaves');
   }
  }
  for(const [k,t] of this.edits.get(id)||[]){if(t)blocks.set(k,t);else blocks.delete(k);}
  this.data.set(id,blocks);
  while(this.data.size>DATA_LIMIT)this.data.delete(this.data.keys().next().value);
  return blocks;
 }
 get(x,y,z){if(!inside(x,z)||y<0||y>40)return;return this.load(cx(x),cx(z)).get(key(x,y,z));}
 set(x,y,z,t){
  if(!inside(x,z)||y<0||y>40)return;
  const ix=cx(x),iz=cx(z),id=chunkKey(ix,iz),k=key(x,y,z);
  const blocks=this.load(ix,iz);
  if(!this.edits.has(id))this.edits.set(id,new Map());
  this.edits.get(id).set(k,t||null);
  if(t)blocks.set(k,t);else blocks.delete(k);
  for(const [X,Z] of [[x,z],[x-1,z],[x+1,z],[x,z-1],[x,z+1]]){
   const neighbor=chunkKey(cx(X),cx(Z));if(this.desired.has(neighbor))this.pending.add(neighbor);
  }
 }
 remove(id){
  const old=this.visible.get(id);
  if(!old)return;
  for(const mesh of old.meshes){this.scene.remove(mesh);mesh.dispose();}
  for(const light of old.lights)this.scene.remove(light);
  this.visible.delete(id);
 }
 build(ix,iz){
  const id=chunkKey(ix,iz);this.remove(id);
  const blocks=this.load(ix,iz), east=this.load(ix+1,iz),west=this.load(ix-1,iz),north=this.load(ix,iz-1),south=this.load(ix,iz+1);
  const lookup=(x,y,z)=>(cx(x)<ix?west:cx(x)>ix?east:cx(z)<iz?north:cx(z)>iz?south:blocks).get(key(x,y,z));
  const groups=Object.fromEntries(types.map(t=>[t,[]]));
  for(const [k,t] of blocks){
   const [x,y,z]=k.split(',').map(Number);
   const adj=[lookup(x+1,y,z),lookup(x-1,y,z),lookup(x,y+1,z),lookup(x,y,z+1),lookup(x,y,z-1),y===0?t:lookup(x,y-1,z)];
   if(t==='water'?adj.every(v=>!!v):adj.every(v=>v&&v!=='torch'&&v!=='water'))continue;
   groups[t].push([x,y,z]);
  }
  const meshes=[],lights=[],matrix=new THREE.Matrix4();
  for(const t of types){
   const list=groups[t];if(!list.length)continue;
   const mesh=new THREE.InstancedMesh(this.geometry,this.materials[t],list.length);
   list.forEach(([x,y,z],i)=>{
    if(t==='torch'){matrix.makeScale(.15,.55,.15);matrix.setPosition(x+.5,y+.275,z+.5);if(lights.length<2){const l=new THREE.PointLight(0xffbc72,8,6);l.position.set(x+.5,y+.62,z+.5);this.scene.add(l);lights.push(l);}}
    else if(t==='water'){matrix.makeScale(1,.93,1);matrix.setPosition(x+.5,y+.465,z+.5);}
    else matrix.makeTranslation(x+.5,y+.5,z+.5);
    mesh.setMatrixAt(i,matrix);
   });
   mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();this.scene.add(mesh);meshes.push(mesh);
  }
  this.visible.set(id,{meshes,lights});this.pending.delete(id);
 }
 stream(x,z,budget=1){
  const ix=cx(x),iz=cx(z),center=chunkKey(ix,iz);
  if(center!==this.center){
   this.center=center;this.near=[];
   for(let dx=-RENDER_RADIUS;dx<=RENDER_RADIUS;dx++)for(let dz=-RENDER_RADIUS;dz<=RENDER_RADIUS;dz++){
    const X=ix+dx,Z=iz+dz;
    if(X*CHUNK<HALF&&X*CHUNK>=-HALF&&Z*CHUNK<HALF&&Z*CHUNK>=-HALF)this.near.push({X,Z,id:chunkKey(X,Z),distance:dx*dx+dz*dz});
   }
   this.near.sort((a,b)=>a.distance-b.distance);
   this.desired=new Set(this.near.map(n=>n.id));
   for(const id of this.visible.keys())if(!this.desired.has(id))this.remove(id);
   for(const id of this.pending)if(!this.desired.has(id))this.pending.delete(id);
  }
  let count=0;
  for(const near of this.near)if(this.pending.has(near.id)||!this.visible.has(near.id)){
   this.build(near.X,near.Z);if(++count>=budget)break;
  }
 }
 rebuild(){/* Dirty rendered chunks are replaced incrementally by stream(). */}
 ray(origin,direction,max=6){let prev=null,last='';for(let d=0;d<=max;d+=.04){let x=Math.floor(origin.x+direction.x*d),y=Math.floor(origin.y+direction.y*d),z=Math.floor(origin.z+direction.z*d),k=key(x,y,z);if(k===last)continue;last=k;let t=this.get(x,y,z);if(t&&t!=='water')return {x,y,z,type:t,prev,distance:d};prev={x,y,z};}return null;}
}
