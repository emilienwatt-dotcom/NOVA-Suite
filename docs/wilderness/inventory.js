export const STACK=64;
export class Inventory {
 constructor(size=9){this.slots=Array.from({length:size},()=>null);}
 count(type){return this.slots.reduce((n,s)=>n+(s?.type===type?s.count:0),0);}
 space(type){return this.slots.reduce((n,s)=>n+(!s?STACK:s.type===type?STACK-s.count:0),0);}
 add(type,n=1){if(this.space(type)<n)return false;for(const s of this.slots){if(s?.type===type&&s.count<STACK){let amount=Math.min(n,STACK-s.count);s.count+=amount;n-=amount;if(!n)return true;}}for(let i=0;i<this.slots.length;i++){if(!this.slots[i]){let amount=Math.min(n,STACK);this.slots[i]={type,count:amount};n-=amount;if(!n)return true;}}return true;}
 remove(type,n=1){if(this.count(type)<n)return false;for(let i=0;i<this.slots.length;i++){let s=this.slots[i];if(s?.type===type){let amount=Math.min(n,s.count);s.count-=amount;n-=amount;if(!s.count)this.slots[i]=null;if(!n)return true;}}return true;}
 removeSlot(i){const s=this.slots[i];if(!s)return false;s.count--;if(!s.count)this.slots[i]=null;return true;}
 craft(ingredients,result,amount=1){for(const [t,n] of Object.entries(ingredients))if(this.count(t)<n)return false;
  // Simulate first so a full hotbar cannot consume ingredients without producing output.
  const copy=new Inventory(this.slots.length);copy.slots=this.slots.map(s=>s?{...s}:null);for(const [t,n] of Object.entries(ingredients))copy.remove(t,n);if(!copy.add(result,amount))return false;this.slots=copy.slots;return true;}
}
