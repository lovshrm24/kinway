import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {deflateSync} from 'node:zlib';
import {MapManager} from '../map-manager.mjs';
import {regions} from '../regions.mjs';
import {allowed,remote,space,reserve} from '../fetch-map.mjs';
import {compileCanada,regional} from '../canada.mjs';
import '../public/streets.js';

test('Canadian catalog contains the 10 provinces and 3 territories, with no URL supplied by a client',()=>{
 const ca=regions.filter(r=>r.group==='Canada');
 assert.deepEqual(ca.map(r=>r.name).sort(),['Alberta','British Columbia','Manitoba','New Brunswick','Newfoundland and Labrador','Northwest Territories','Nova Scotia','Nunavut','Ontario','Prince Edward Island','Quebec','Saskatchewan','Yukon']);
 assert.equal(new Set(regions.map(r=>r.id)).size,regions.length);
 for(const r of regions){
  assert.equal(allowed(r.url),r.url);assert.match(r.id,/^[a-z0-9-]+$/);
 }
 assert.equal(space(1000,true),6000+reserve);
});
test('Only the download host can serve updates, with no user data in the request',async()=>{
 const r=regions.find(r=>r.id==='ca-ontario');let count=0;
 const request=async(url,init)=>{
  assert.equal(url,r.url);assert.equal(init.redirect,'manual');
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept-Encoding','User-Agent']);
  count++;
  return new Response(null,{status:307,headers:{location:'https://other.invalid/map.mbtiles'}});
 };
 await assert.rejects(()=>remote(r,'GET',undefined,request),/blocked/);assert.equal(count,1);
 for(const bad of ['http://download.geofabrik.de/map.mbtiles',r.url+'?query=1','https://download.geofabrik.de.example.org/a.mbtiles'])assert.throws(()=>allowed(bad));
});
test('Administration, region validation and restart cleanup',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'kinway-'));
 writeFileSync(join(tmp,'.source'),'interrupted');
 const m=new MapManager(tmp);
 try{
  assert.equal(existsSync(join(tmp,'.source')),false);
  for(const op of ['list','status','size','start','cancel','remove']){
    await assert.rejects(()=>m.action(false,{op,id:'ca-ontario'}),e=>e.status===403);
  }
  await assert.rejects(()=>m.action(true,{op:'start',id:'../map'}));
  const list=await m.action(true,{op:'list'});assert.equal(list.regions.length,369);
  assert.ok(!list.regions.some(r=>r.url));
 }finally{await m.close();rmSync(tmp,{recursive:true,force:true})}
});
// A miniature Canadian-format OSM PBF with two dense nodes and one named road.
const bytes=(...v)=>Buffer.concat(v.map(a=>Buffer.from(a)));
const num=n=>n<128?[n]:[n%128+128,...num(Math.floor(n/128))];
const zz=n=>num(n<0?-n*2-1:n*2);
const field=(k,body)=>bytes(num(k*8+2),num(Buffer.from(body).length),body);
function block(type,b){
 const blob=field(3,deflateSync(b)),h=bytes(field(1,type),[24],num(blob.length)),n=Buffer.alloc(4);
 n.writeUInt32BE(h.length);return bytes(n,h,blob);
}
test('Canadian conversion, persistent map lookup, street matching and local removal',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'kinway-')),path=join(tmp,'ca-ontario.kwmap');
 const strings=bytes(...['','highway','residential','name','Test Road','maxspeed','50'].map(s=>field(1,s)));
 const nodes=bytes(field(1,bytes(zz(5000000000),zz(1))),field(8,bytes(zz(460000000),zz(0))),field(9,bytes(zz(-630000000),zz(2000))),field(10,[0,0]));
 const way=bytes(field(2,[1,3,5]),field(3,[2,4,6]),field(8,bytes(zz(5000000000),zz(1))));
 const raw=bytes(field(1,strings),field(2,field(2,nodes)),field(2,field(3,way)));
 const src=join(tmp,'sample.osm.pbf');writeFileSync(src,bytes(block('OSMHeader',Buffer.alloc(0)),block('OSMData',raw)));
 let m;
 try{
  assert.equal(compileCanada(src,join(tmp,'nodes'),path),1);
  const map=regional(path),p={lon:-62.9999,lat:46,acc:4};
  const [x,y]=KinwayStreets.project(p).map(v=>Math.floor(v*16384));
  assert.equal(KinwayStreets.match(p,KinwayStreets.decode(map.image(14,x,y)),14),'Test Road');
  assert.deepEqual(KinwayStreets.roadAt(p,KinwayStreets.decode(map.image(14,x,y)),14),{name:'Test Road',limit:50});
  map.close();m=new MapManager(tmp);assert.equal(m.status().installed[0].id,'ca-ontario');
  await m.action(true,{op:'remove',id:'ca-ontario'});assert.equal(m.current,null);assert.ok(existsSync(src));
 }finally{await m?.close();rmSync(tmp,{recursive:true,force:true})}
});
