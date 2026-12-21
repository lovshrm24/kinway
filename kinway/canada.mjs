// Convert ordered Geofabrik OSM PBF to an on-disk road index. Runs in a worker.
// Geometry is stored in Web Mercator units and encoded as local vector tiles on demand.
import {DatabaseSync} from 'node:sqlite';
import {inflateSync} from 'node:zlib';
import {openSync,closeSync,readSync,statSync} from 'node:fs';
const SIZE=2**27;
const zig=n=>n%2?-(n+1)/2:n/2;
class PB {
 constructor(bytes){this.b=bytes;this.i=0}
 get left(){return this.b.length-this.i}
 uint(){
  let n=0,m=1;
  for(let j=0;j<10&&this.left;j++){
    const c=this.b[this.i++];n+=(c&127)*m;
    if(c<128)return n;
    m*=128;
  }
  throw Error('Malformed integer');
 }
 field(cb){
  while(this.left){
    const key=this.uint(),wire=key%8,id=Math.floor(key/8);
    if(wire===0){cb(id,this.uint());continue}
    const size=wire===2?this.uint():wire===1?8:wire===5?4:-1;
    if(size<0||size>this.left)throw Error('Invalid field');
    const i=this.i;this.i+=size;
    if(wire===2)cb(id,this.b.subarray(i,this.i));
  }
 }
}
function fields(buf){const v=[];new PB(buf).field((k,b)=>{if(k<=35)v[k]=b});return v}
function* blocks(path){
 const fd=openSync(path,'r'),size=statSync(path).size;
 let position=0;
 function read(n){
  if(!(n>0&&n<=33554432&&n<=size-position))throw Error('Truncated map');
  const b=Buffer.allocUnsafe(n);
  let used=0;
  while(used<n){const count=readSync(fd,b,used,n-used,null);if(!count)throw Error('Incomplete map');used+=count}
  position+=n;return b;
 }
 try{
  let header=false;
  while(position<size){
   const n=read(4).readUInt32BE();
   if(n>65536)throw Error('Invalid map header');
   const h=fields(read(n)),type=h[1].toString(),blob=fields(read(h[3]));
   if(type==='OSMHeader'){header=true;continue}
   if(type!=='OSMData'||!header)throw Error('Unsupported map');
   const raw=blob[1]||inflateSync(blob[3],{maxOutputLength:33554432});
   if(blob[2]&&blob[2]!==raw.length)throw Error('Incomplete block');
   const groups=[],strings=[];let granularity=100;
   new PB(raw).field((k,v)=>{
    if(k===1)new PB(v).field((id,s)=>{if(id===1)strings.push(s.toString())});
    if(k===2)groups.push(v);
    if(k===17)granularity=v;
    if((k===19||k===20)&&v)throw Error('Unsupported coordinate offset');
   });
   yield {position,size,groups,strings,unit:granularity/1e9};
  }
 }finally{closeSync(fd)}
}
const placeZoom=new Map([['city',4],['town',7],['village',10],['hamlet',12],['suburb',12],['neighbourhood',13]]);
function category(p){
 if(p.highway&&p.area!=='yes'){
  const kind=p.highway.replace(/_link$/,'');
  if(!/^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|road|service|pedestrian|busway|track|cycleway|footway|path|steps)$/.test(kind))return;
  return ['streets',kind,({motorway:5,trunk:6,primary:7,secondary:9,tertiary:10,unclassified:11,residential:12,service:13})[kind]||14];
 }
 if(['river','canal','stream'].includes(p.waterway))return ['water_lines',p.waterway,p.waterway==='river'?9:13];
 if(p.natural==='water'||p.landuse==='reservoir')return ['water_polygons','water',11];
 if(p.leisure==='park'||p.landuse==='recreation_ground')return ['land','park',12];
}
function project(lon,lat){
 return [Math.round((lon+180)/360*SIZE),Math.round((1-Math.asinh(Math.tan(Math.min(85,Math.max(-85,lat))*Math.PI/180))/Math.PI)/2*SIZE)];
}
function tags(keys,vals,strings){
 const p=Object.create(null);
 if(keys&&vals){
  const a=new PB(keys),b=new PB(vals);
  while(a.left)p[strings[a.uint()]]=strings[b.uint()];
 }
 return p;
}
export function compileCanada(input,temp,output,progress=()=>{}){
 const nodes=new DatabaseSync(temp),map=new DatabaseSync(output);
 try{
  for(const db of [nodes,map])db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-32768; PRAGMA locking_mode=EXCLUSIVE; PRAGMA temp_store=FILE;');
  nodes.exec('CREATE TABLE nodes(id INTEGER PRIMARY KEY,lon INTEGER,lat INTEGER);BEGIN');
  map.exec(`CREATE TABLE features(id INTEGER PRIMARY KEY,layer TEXT,kind TEXT,name TEXT,xy BLOB,maxspeed TEXT);
   CREATE VIRTUAL TABLE area USING rtree_i32(id,x1,x2,y1,y2,z1,z2);
   CREATE TABLE info(lon REAL,lat REAL,roads INTEGER);BEGIN`);
  const save=nodes.prepare('INSERT INTO nodes VALUES(?,?,?)'),get=nodes.prepare('SELECT lon,lat FROM nodes WHERE id=?');
  const feature=map.prepare('INSERT INTO features VALUES(?,?,?,?,?,?)'),area=map.prepare('INSERT INTO area VALUES(?,?,?,?,?,?,14)');
  let count=0,roads=0,center,priority=-1;
  function add(layer,kind,name,z,coords,maxspeed=null){
    if(!coords.length)return;
    let x1=SIZE,x2=0,y1=SIZE,y2=0;
    for(let i=0;i<coords.length;i+=2){
      const x=coords[i],y=coords[i+1];x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
    }
    if(layer==='streets')roads++;
    feature.run(++count,layer,kind,(name||'').slice(0,150),new Int32Array(coords),maxspeed);
    area.run(count,x1,x2,y1,y2,z);
  }
  function node(id,lon,lat,unit,p){
   const x=lon*unit,y=lat*unit;
   save.run(id,Math.round(x*1e7),Math.round(y*1e7));
   if(!center)center=[x,y];
   if(p?.name&&placeZoom.has(p.place)){
    add('place_labels',p.place,p.name,placeZoom.get(p.place),project(x,y));
    const score=(Number(p.population)||0)+(14-placeZoom.get(p.place))*5000;
    if(score>priority){priority=score;center=[x,y]}
   }
  }
  for(const {position,size,groups,strings,unit} of blocks(input)){
   for(const group of groups)new PB(group).field((type,raw)=>{
     if(type>3)return;
     const v=fields(raw);
     if(type===2){
       const ids=new PB(v[1]),latitudes=new PB(v[8]),longitudes=new PB(v[9]),kv=v[10]?new PB(v[10]):null;
       let id=0,lat=0,lon=0;
       while(ids.left){
        id+=zig(ids.uint());lat+=zig(latitudes.uint());lon+=zig(longitudes.uint());
        let p;
        while(kv?.left){
         const k=kv.uint();if(!k)break;
         const key=strings[k],value=strings[kv.uint()];
         if(key==='place'||key==='name'||key==='population'){p??={};p[key]=value}
        }
        node(id,lon,lat,unit,p);
       }
     }else if(type===1){
       node(zig(v[1]),zig(v[9]),zig(v[8]),unit,tags(v[2],v[3],strings));
     }else if(type===3){
       const p=tags(v[2],v[3],strings),cls=category(p);
       if(!cls||!v[8])return;
       const [layer,kind,z]=cls,refs=new PB(v[8]),coords=[];
       let id=0;
       while(refs.left){
        id+=zig(refs.uint());const pt=get.get(id);if(!pt)return;
        coords.push(...project(pt.lon/1e7,pt.lat/1e7));
       }
       if(coords.length<4)return;
       if(['land','water_polygons'].includes(layer)&&(coords[0]!==coords.at(-2)||coords[1]!==coords.at(-1)))return;
       const variable=Object.keys(p).some(k=>/^maxspeed:(forward|backward|conditional|lanes|variable)(:|$)/.test(k));
       const maxspeed=layer==='streets'&&!variable&&p.maxspeed?.length<=20?p.maxspeed:null;
       add(layer,kind,p.name||p.ref,z,coords,maxspeed);
     }
   });
   progress(position,size,roads);
  }
  if(!roads||!center)throw Error('No roads found');
  map.prepare('INSERT INTO info VALUES(?,?,?)').run(...center,roads);
  map.exec('COMMIT'); nodes.exec('COMMIT');
  return roads;
 }finally{nodes.close();map.close()}
}

// Emit the road, label and context layers consumed by the existing local canvas.
function uint(n,bytes){
 while(n>=128){bytes.push(128+n%128);n=Math.floor(n/128)}
 bytes.push(n);
}
function message(id,b){
 const h=[];uint(id*8+2,h);uint(b.length,h);
 return Buffer.concat([Buffer.from(h),b]);
}
function layerBytes(name,list){
 const dict=new Map(),parts=[Buffer.from([120,2]),message(1,Buffer.from(name))];
 function value(s){if(!dict.has(s))dict.set(s,dict.size);return dict.get(s)}
 for(const {kind,label,geo,type,maxspeed} of list){
   if(name==='street_labels'&&!label)continue;
   const tags=[0];uint(value(kind),tags);
   if(label){tags.push(1);uint(value(label),tags)}
   if(maxspeed){tags.push(2);uint(value(maxspeed),tags)}
   parts.push(message(2,Buffer.concat([message(2,Buffer.from(tags)),Buffer.from([24,type]),geo])));
 }
 parts.push(message(3,Buffer.from('kind')),message(3,Buffer.from('name')),message(3,Buffer.from('maxspeed')));
 for(const s of dict.keys())parts.push(message(4,message(1,Buffer.from(s))));
 parts.push(Buffer.from([40,128,32]));
 return message(3,Buffer.concat(parts));
}
function tile(q,z,x,y){
 if(z<4||z>14||x<0||y<0||x>=2**z||y>=2**z)return;
 const step=SIZE/2**z,x0=x*step,y0=y*step,buffer=step/32,layers=new Map();
 let total=0;
 for(const row of q.iterate(x0-buffer,x0+step+buffer,y0-buffer,y0+step+buffer,z,z)){
  const type=row.layer==='place_labels'?1:['land','water_polygons'].includes(row.layer)?3:2;
  const points=[],v=new DataView(row.xy.buffer,row.xy.byteOffset,row.xy.byteLength);
  let ax=0,ay=0;
  for(let i=0;i<v.byteLength;i+=8){
   const bx=Math.round((v.getInt32(i,true)-x0)*4096/step),by=Math.round((v.getInt32(i+4,true)-y0)*4096/step);
   if(i&&bx===ax&&by===ay)continue;
   points.push(bx-ax,by-ay);ax=bx;ay=by;
  }
  if(points.length<type*2)continue;
  if((total+=points.length)>540000)break;
  const a=[9];
  for(let i=0;i<points.length;i++){
    if(i===2)uint((points.length/2-1)*8+2,a);
    const d=points[i];uint(d<0?-2*d-1:d*2,a);
  }
  if(type===3)a.push(15);
  if(!layers.has(row.layer))layers.set(row.layer,[]);
  layers.get(row.layer).push({kind:row.kind,label:row.name,maxspeed:row.maxspeed,type,geo:message(4,Buffer.from(a))});
 }
 if(!layers.size)return;
 const parts=[];
 for(const [name,list] of layers){
   parts.push(layerBytes(name,list));
   if(name==='streets'&&z>=9)parts.push(layerBytes('street_labels',list));
 }
 return Buffer.concat(parts);
}
export function regional(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;PRAGMA cache_size=-4096');
  const {lat,lon,roads}=db.prepare('SELECT * FROM info').get();
  if(!roads||!Number.isFinite(lat)||!Number.isFinite(lon))throw Error('Invalid coverage');
  const speed=db.prepare('PRAGMA table_info(features)').all().some(c=>c.name==='maxspeed');
  const q=db.prepare(`SELECT layer,kind,name,xy${speed?',maxspeed':''} FROM area a CROSS JOIN features f ON a.id=f.id
    WHERE x2>=? AND x1<=? AND y2>=? AND y1<=? AND z1<=? AND z2>=? LIMIT 10000`);
  return {vector:true,min:4,max:14,center:{lat,lon},roads,type:'application/octet-stream',
    attribution:'© OpenStreetMap contributors · ODbL',close:()=>db.close(),image:(z,x,y)=>tile(q,z,x,y)};
 }catch(e){db.close();throw e}
}
