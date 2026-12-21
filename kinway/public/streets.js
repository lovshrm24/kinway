'use strict';
// Small, self-contained Shortbread 1.0 renderer. All tile URLs are relative to HA ingress.
globalThis.KinwayStreets=(()=>{
 const text=new TextDecoder();
 class Reader {
  constructor(bytes){this.bytes=bytes;this.i=0}
  get left(){return this.bytes.length-this.i}
  uint(){
    let n=0;
    for(let shift=0;shift<70;shift+=7){
      if(this.left<=0)throw Error('Short field');
      const b=this.bytes[this.i++];
      n+=(b&127)*2**shift;
      if(b<128)return n;
    }
    throw Error('Long field');
  }
  signed(){const n=this.uint();return (n>>>1)^-(n&1)}
  fields(cb){
    while(this.left){
      const tag=this.uint(),wire=tag&7;
      if(wire===0){cb(tag>>>3,this.uint());continue}
      const n=wire===2?this.uint():wire===1?8:wire===5?4:-1;
      if(n<0||n>this.left)throw Error('Bad tile length');
      const start=this.i;this.i+=n;
      if(wire===2)cb(tag>>>3,this.bytes.subarray(start,this.i));
    }
  }
 }
 const wanted=new Set(['water_polygons','water_lines','ocean','land','sites','buildings','streets','street_labels','place_labels','street_polygons','public_transport']);
 const roadType=kind=>/^(motorway|trunk)/.test(kind)?5:/^primary/.test(kind)?4:/^secondary/.test(kind)?3:/^tertiary/.test(kind)?2:/^(residential|unclassified|living_street|road|service|pedestrian|busway)/.test(kind)?1:0;
 function limit(tags){
   if(Object.keys(tags).some(k=>/^maxspeed:(forward|backward|conditional|lanes|variable)(:|$)/.test(k)))return null;
   const m=String(tags.maxspeed??'').trim().match(/^(\d+(?:\.\d+)?)\s*(km\/h|kph|kmh|mph)?$/i);
   if(!m)return null;
   const kmh=Number(m[1])*(m[2]?.toLowerCase()==='mph'?1.609344:1);
   return kmh>0&&kmh<=250?kmh:null;
 }
 function decode(bytes){
   const out=[];let vertices=0;
   new Reader(bytes).fields((id,layer)=>{
     if(id!==3)return;
     let key='',extent=4096;
     const keys=[],values=[],features=[];
     new Reader(layer).fields((i,v)=>{
       if(i===1)key=text.decode(v);
       if(i===2)features.push(v);
       if(i===3)keys.push(text.decode(v));
       if(i===4)values.push(v);
       if(i===5)extent=v;
     });
     if(!wanted.has(key)||!Number.isInteger(extent)||extent<=0)return;
     const val=values.map(raw=>{
       let value='';
       new Reader(raw).fields((k,v)=>{if(k===1)value=text.decode(v).slice(0,120);else if(k===4||k===5)value=v;else if(k===6)value=(v>>>1)^-(v&1);else if(k===7)value=!!v});
       return value;
     });
     for(const f of features){
       const p=Object.create(null);let geo,typ;
       new Reader(f).fields((i,v)=>{
         if(i===2){
           const tags=new Reader(v);
           while(tags.left){const k=keys[tags.uint()],value=val[tags.uint()];if(k)p[k]=value}
         }
         if(i===3)typ=v;
         if(i===4)geo=v;
       });
       if(!geo||!typ)continue;
       let x=0,y=0,path;
       const paths=[],g=new Reader(geo);
       while(g.left){
         const cmd=g.uint(),op=cmd&7,n=cmd>>>3;
         if(op===7)continue;
         if((op!==1&&op!==2)||n>g.left/2||(vertices+=n)>850000)throw Error('Bad geometry');
         for(let j=0;j<n;j++){
           if(op===1){path=[];paths.push(path)}
           x+=g.signed();y+=g.signed();path.push(x/extent,y/extent);
         }
       }
       const kind=p.kind||'',name=String(p.name||p.name_en||p.ref||'').replace(/\s+/g,' ');
       if(paths.length)out.push({key,kind,name,typ,paths,rank:roadType(kind),limit:limit(p),bridge:p.bridge,tunnel:p.tunnel});
     }
   });
   return out;
 }
 const cache=new Map();
 function load(z,x,y,vector){
   const k='tile/'+z+'/'+x+'/'+y;
   const old=cache.get(k);
   if(old&&(!old.failed||Date.now()-old.failed<60000))return old;
   const entry={};
   cache.set(k,entry);
   while(cache.size>36)cache.delete(cache.keys().next().value);
   entry.promise=(async()=>{
     try{
       if(vector){
         const raw=globalThis.kinwaySampleTile?await globalThis.kinwaySampleTile(k):await (async()=>{
           const r=await fetch(k,{signal:AbortSignal.timeout(18000)});
           if(!r.ok)throw Error('Tile unavailable');
           return new Uint8Array(await r.arrayBuffer());
         })();
         entry.data=decode(raw);
       }else{
         const img=new Image();img.src=k;await img.decode();entry.data=img;
       }
     }catch{entry.failed=Date.now()}
     return entry.data;
   })();
   return entry;
 }
 const project=p=>[(p.lon+180)/360,(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,p.lat))*Math.PI/180))/Math.PI)/2];
 // Distance to the nearest segment, in local Mercator tile coordinates.
 function closest(p,features,z,geometry=false){
   if(!p||p.acc>25)return '';
   const n=2**z,[u,v]=project(p).map(k=>k*n),x=u-Math.floor(u),y=v-Math.floor(v);
   const metres=40075016.686*Math.cos(p.lat*Math.PI/180)/n;
   let best=Infinity,other=Infinity,road,identity;
   for(const f of features){
     if(f.key!==(geometry?'streets':'street_labels')||!f.rank||!geometry&&!f.name||f.kind==='pedestrian')continue;
     const key=(f.name||'')+'|'+f.limit;
     for(const line of f.paths)for(let i=2;i<line.length;i+=2){
       const a=line[i-2],b=line[i-1],dx=line[i]-a,dy=line[i+1]-b;
       const fraction=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
       const d=Math.hypot(x-a-fraction*dx,y-b-fraction*dy)*metres;
       if(d<best){if(identity!==key)other=best;best=d;road=f;identity=key}
       else if(identity!==key&&d<other)other=d;
     }
   }
   return best<=Math.max(9,Math.min(20,p.acc+5))&&other-best>=4?road:'';
 }
 function match(p,features,z){return closest(p,features,z)?.name||''}
 function roadAt(p,features,z){
   const label=closest(p,features,z),road=closest(p,features,z,true);
   if(!road&&!label)return null;
   const name=label?.name||road?.name||'Unnamed road';
   const disagreement=road&&label&&(road.name&&road.name!==label.name||
     road.limit&&label.limit&&road.limit!==label.limit);
   const kmh=disagreement||!road&&features.some(f=>f.key==='streets')?null:road?.limit??label?.limit??null;
   return {name,limit:kmh};
 }
 async function lookup(points,z,alive){
   const result=[],groups=new Map(),stride=1;
   for(let i=0;i<points.length;i+=stride){
     const p=points[i];if(p.acc>25)continue;
     const [x,y]=project(p).map(t=>Math.floor(t*2**z)),k=x+'/'+y;
     if(!groups.has(k))groups.set(k,{x,y,items:[]});
     groups.get(k).items.push({p,i});
   }
   const tasks=[...groups.values()];
   async function worker(){
     while(tasks.length&&alive()){
       const {x,y,items}=tasks.shift(),features=await load(z,x,y,true).promise;
       if(features)for(const {p,i} of items){const road=roadAt(p,features,z);if(road)result.push({...road,p,i})}
     }
   }
   await Promise.all([worker(),worker(),worker()]);
   return result.sort((a,b)=>a.i-b.i);
 }
 function drawVector(ctx,features,x,y,size,z,labels){
   ctx.save();ctx.beginPath();ctx.rect(x,y,size+.5,size+.5);ctx.clip();
   ctx.fillStyle='#f4f2ea';ctx.fillRect(x,y,size+1,size+1);
   const fills=[],roads=[];
   for(const f of features){
     const {key,kind,paths,rank,name}=f;
     if(key==='place_labels'||key==='street_labels'){
       const town=key==='place_labels';
       if(!name||(!town&&(!rank||z<12||z<14&&rank<3)))continue;
       const line=paths.reduce((a,b)=>a.length>b.length?a:b);
       let i=0,j=0,angle=0;
       if(!town&&line.length>=4){
         const mid=Math.floor(line.length/4)*2;
         i=Math.max(0,mid-4);j=Math.min(line.length-2,mid+4);
         angle=Math.atan2(line[j+1]-line[i+1],line[j]-line[i]);
         if(angle>Math.PI/2)angle-=Math.PI;if(angle< -Math.PI/2)angle+=Math.PI;
       }
       const center=Math.floor((i+j)/4)*2;
       labels.push({name,x:x+size*line[center],y:y+size*line[center+1],angle,rank:town?7:rank,town});
       continue;
     }
     if(key==='streets'){if(rank||z>=16)roads.push(f);continue}
     let color,order=1,stroke=0;
     if(key==='land'||key==='sites'){
       color=/park|grass|garden|wood|green|forest|meadow|recreation|cemetery|scrub|pitch|orchard|allotment|golf|tree/.test(kind)?'#d1e7c7':
         /commercial|industrial|retail/.test(kind)?'#e9e4e4':/sand|beach/.test(kind)?'#f2e5bd':null;
     }
     if(key==='water_polygons'||key==='ocean'){color='#abd8ea';order=2}
     if(key==='water_lines'){color='#92cbe2';order=3;stroke=kind==='river'?3:1.2}
     if(key==='buildings'&&z>=15){color='#dfdbd1';order=4}
     if(key==='street_polygons'){color='#fffdf8';order=5}
     if(key==='public_transport'&&kind==='rail'){color='#b7b3ac';order=6;stroke=1}
     if(color)fills.push({paths,color,order,stroke});
   }
   function path(paths){
     ctx.beginPath();
     for(const line of paths){
       ctx.moveTo(x+line[0]*size,y+line[1]*size);
       for(let i=2;i<line.length;i+=2)ctx.lineTo(x+line[i]*size,y+line[i+1]*size);
     }
   }
   for(const f of fills.sort((a,b)=>a.order-b.order)){
     path(f.paths);
     if(f.stroke){ctx.lineWidth=f.stroke;ctx.strokeStyle=f.color;ctx.stroke()}
     else {ctx.fillStyle=f.color;ctx.fill('evenodd')}
   }
   ctx.lineCap='round';ctx.lineJoin='round';
   roads.sort((a,b)=>a.rank-b.rank);
   for(const casing of [true,false])for(const f of roads){
     const r=f.rank;
     if(!r&&casing)continue;
     const width=Math.max(.75,Math.min(24,(r===0?1.1:r===1?3.5:3+r)*2**((z-15)*.38)));
     ctx.lineWidth=width+(casing?1.6:0);
     ctx.strokeStyle=casing?(r>2?'#d4af72':'#d2d0c7'):r>=4?'#ffcc81':r===3?'#ffe2a5':r===0?'#d6cbbd':'#ffffff';
     ctx.setLineDash(f.tunnel||!r?[3,3]:[]);
     path(f.paths);ctx.stroke();
   }
   ctx.restore();
 }
 function paint(ctx,atlas,cx,cy,z,w,h,redraw){
   const level=Math.min(z,atlas.max),size=256*2**(z-level),n=2**level;
   if(level<atlas.min)return 'Zoom in for coverage';
   const labels=[],used=[],seen=new Set();
   let waiting=0,shown=0;
   for(let x=Math.floor(cx*n-w/(2*size));x<=cx*n+w/(2*size);x++)
   for(let y=Math.floor(cy*n-h/(2*size));y<=cy*n+h/(2*size);y++){
     if(x<0||y<0||x>=n||y>=n)continue;
     const e=load(level,x,y,atlas.vector);
     if(!e.data){
       if(!e.failed){waiting++;if(e.callback!==redraw){e.callback=redraw;e.promise.then(()=>{e.callback=null;redraw()})}}
       continue;
     }
     shown++;
     const left=Math.round(w/2+(x-cx*n)*size),top=Math.round(h/2+(y-cy*n)*size);
     if(atlas.vector)drawVector(ctx,e.data,left,top,size,z,labels);
     else ctx.drawImage(e.data,left,top,size,size);
   }
   ctx.save();
   for(const l of labels.sort((a,b)=>b.rank-a.rank)){
     if(seen.has(l.name)||l.x<15||l.y<20||l.x>w-15||l.y>h-30)continue;
     const font=l.town?'bold 13px sans-serif':(z>=16?'12':'11')+'px sans-serif';
     ctx.font=font;
     const r=ctx.measureText(l.name).width/2+5,dx=Math.abs(Math.cos(l.angle))*r+8,dy=Math.abs(Math.sin(l.angle))*r+8;
     if(l.x<dx||l.x>w-dx||l.y<dy||l.y>h-dy||used.some(a=>Math.abs(l.x-a.x)<dx+a.dx&&Math.abs(l.y-a.y)<dy+a.dy))continue;
     used.push({...l,dx,dy});seen.add(l.name);
     ctx.save();ctx.translate(l.x,l.y);ctx.rotate(l.angle);ctx.textAlign='center';ctx.textBaseline='middle';
     ctx.strokeStyle='#fffefa';ctx.lineWidth=3.5;ctx.lineJoin='round';ctx.strokeText(l.name,0,0);
     ctx.fillStyle=l.town?'#304c47':'#566361';ctx.fillText(l.name,0,0);ctx.restore();
   }
   ctx.restore();
   return shown?'':waiting?'Loading local map…':'No local tiles here';
 }
 return {decode,project,match,limit,roadAt,lookup,paint,clear:()=>cache.clear()};
})();
