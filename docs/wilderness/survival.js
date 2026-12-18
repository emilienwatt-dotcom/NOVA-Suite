import {SIZE} from './world.js';
import * as THREE from './vendor/three.module.js';
export const FOODS={apple:{name:'Apple',hunger:2},raw_beef:{name:'Raw Beef',hunger:2},cooked_beef:{name:'Steak',hunger:4},raw_pork:{name:'Raw Porkchop',hunger:2},cooked_pork:{name:'Cooked Porkchop',hunger:4}};
export const SMELTS={raw_beef:'cooked_beef',raw_pork:'cooked_pork',cobblestone:'stone'};
export const FUEL_USES=8,COOK_SECONDS=10;
const TYPES={
 cow:{food:'raw_beef',name:'Cow',body:0x6f4433,head:0x624233,leg:0x93684e,snout:0xc1988e},
 pig:{food:'raw_pork',name:'Pig',body:0xe395a7,head:0xe49aae,leg:0xd68e9f,snout:0xd66c86},
};
const seeds=[[.5,-2.8,'cow'],[-4,5,'cow'],[9,-3,'pig'],[2,13,'pig'],[-12,-5,'pig'],[24,1,'cow'],[-29,13,'cow'],[35,-18,'pig']];
const cube=new THREE.BoxGeometry(1,1,1),mats=new Map();
function box(group,color,x,y,z,w,h,d){if(!mats.has(color))mats.set(color,new THREE.MeshLambertMaterial({color}));const mesh=new THREE.Mesh(cube,mats.get(color));mesh.position.set(x,y,z);mesh.scale.set(w,h,d);group.add(mesh);return mesh;}
function mob(scene,x,z,species,i){const t=TYPES[species],g=new THREE.Group();box(g,t.body,0,.70,0,.75,.62,1.04);
box(g,t.head,0,.85,-.61,.52,.47,.43);box(g,t.snout,0,.75,-.86,.33,.23,.19);
for(const a of [-1,1]){box(g,0x1b1818,a*.143,.922,-.833,.061,.067,.024);box(g,t.body,a*.20,1.102,-.69,.10,.14,.13);
for(const b of [-1,1])box(g,t.leg,a*.235,.26,b*.34,.19,.52,.19);}
if(species==='cow'){box(g,0xdfd9ca,.38,.72,.14,.012,.30,.34);box(g,0xdfd9ca,-.38,.77,-.15,.012,.31,.28);}
g.position.set(x,0,z);scene.add(g);return {g,species,i,health:2,walk:0,angle:(i+1)*1.85,cooldown:i?1:18};}
function baseY(world,x,z){
 const X=Math.floor(x),Z=Math.floor(z),base=world.ground(X,Z)+1;
 for(let y=base+1;y>=Math.max(0,base-5);y--){
  const ground=world.get(X,y-1,Z);
  if(ground && ['grass','dirt','stone','cobblestone','coal_ore'].includes(ground)&&!world.get(X,y,Z))return y;
 }
 return null;
}
export class WildernessLife {
 constructor(scene,world){this.scene=scene;this.world=world;this.mobs=seeds.map(([x,z,s],i)=>mob(scene,x,z,s,i));this.drops=[];this.center=new THREE.Vector3();this.ray=new THREE.Ray();this.sphere=new THREE.Sphere();this.where=new THREE.Vector3();this.snap=true;}
 restore(data){
  if(!data)return;
  (Array.isArray(data.mobs)?data.mobs:[]).forEach((m,i)=>{const mob=this.mobs[i];if(!mob)return;if(Number.isFinite(m.x)&&Number.isFinite(m.z)&&Math.abs(m.x)<SIZE/2-1&&Math.abs(m.z)<SIZE/2-1)mob.g.position.set(m.x,0,m.z);if(Number.isInteger(m.health))mob.health=Math.max(0,Math.min(2,m.health));});
  for(const d of (Array.isArray(data.drops)?data.drops:[]).slice(0,30))if(Object.hasOwn(FOODS,d.food)&&Number.isFinite(d.x)&&Number.isFinite(d.z)&&Math.abs(d.x)<SIZE/2&&Math.abs(d.z)<SIZE/2)this.drop(d.food,d.x,d.z);
 }
 snapshot(){return {mobs:this.mobs.map(m=>({x:m.g.position.x,z:m.g.position.z,health:m.health})),drops:this.drops.map(d=>({x:d.g.position.x,z:d.g.position.z,food:d.food}))};}
 drop(food,x,z){const g=new THREE.Group();box(g,0xb74944,0,0,0,.28,.12,.21);box(g,0xe4b998,0,.02,.08,.25,.127,.04);g.position.set(x,(baseY(this.world,x,z)??this.world.ground(Math.floor(x),Math.floor(z))+1)+.22,z);this.scene.add(g);this.drops.push({g,food});}
 tick(dt,active,player,pickup){
  for(const m of this.mobs){
   m.g.visible=m.health>0;
   if(!m.g.visible)continue;
   const p=m.g.position;
   if(active){m.cooldown-=dt;if(m.cooldown<=0){m.angle+=1.5+Math.random()*2.4;m.walk=1+Math.random()*1.4;m.cooldown=3+Math.random()*3;}
    if(m.walk>0){m.walk-=dt;let x=p.x+Math.sin(m.angle)*dt*.95,z=p.z+Math.cos(m.angle)*dt*.95;
     const y=baseY(this.world,x,z);if(y!==null&&Math.abs(y-p.y)<1.1&&Math.abs(x)<SIZE/2-2&&Math.abs(z)<SIZE/2-2){p.x=x;p.z=z;}else m.walk=0;
    }
   }
   const y=baseY(this.world,p.x,p.z);if(y!==null)p.y=y;else p.y=this.world.ground(Math.floor(p.x),Math.floor(p.z))+1;
   m.g.rotation.y=m.angle+Math.PI;
  }
  for(let i=this.drops.length-1;i>=0;i--){const d=this.drops[i];d.g.rotation.y+=dt*2.4;if(active&&Math.hypot(d.g.position.x-player.x,d.g.position.z-player.z)<1.35&&Math.abs(d.g.position.y-player.y)<1.25&&pickup(d.food)){this.scene.remove(d.g);this.drops.splice(i,1);}}
 }
 target(camera,block){
  this.ray.origin.copy(camera.position);camera.getWorldDirection(this.ray.direction);
  let limit=4.15,best=null;
  if(block)limit=Math.min(limit,block.distance??6);
  for(const m of this.mobs){if(!m.health)continue;const p=m.g.position;this.sphere.center.set(p.x,p.y+.63,p.z);this.sphere.radius=.66;
   const hit=this.ray.intersectSphere(this.sphere,this.where);if(hit){const d=hit.distanceTo(camera.position);if(d<limit){limit=d;best=m;}}
  }
  return best;
 }
 name(m){return TYPES[m.species].name;}
 attack(m,power){if(!m.health)return false;m.health=Math.max(0,m.health-power);if(!m.health){m.g.visible=false;this.drop(TYPES[m.species].food,m.g.position.x,m.g.position.z);return true;}m.g.rotation.y+=.14;return false;}
}
