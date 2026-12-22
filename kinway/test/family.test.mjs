import test from 'node:test';
import assert from 'node:assert/strict';
import {Family,now} from '../family.mjs';
import {identify,offline,web} from '../http.mjs';
import {connect} from '../home.mjs';
import {fix,hits,distance,step} from '../drive.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const A='a'.repeat(32),B='b'.repeat(32),C='c'.repeat(32);
const users=[A,B,C].map((id,i)=>({id,name:'User '+i,is_active:true,group_ids:i?[]:['system-admin']}));
const zone={id:'zone.home',name:'Home',lat:42,lon:-80,radius:100};
const tracker='device_tracker.my_phone',phone='mobile_app_jay';
function make(path=':memory:'){
 const f=new Family(path);
 f.setUsers(users);
 f.catalog={zones:[zone],trackers:[tracker],sensors:['sensor.bat'],screens:['binary_sensor.interactive'],mobile:[phone]};
 const settings={days:7,stale:10,limit:80,units:'km',zones:[zone.id],people:{[B]:{allow:true,tracker,battery:'sensor.bat',screen:'binary_sensor.interactive'},[A]:{notify:phone}}};
 f.action(A,{type:'configure',settings});
 f.action(B,{type:'sharing',on:true});f.live[B].since=now()-600;
 return f;
}
const pt=(m,t,s=15)=>({t,lat:42+m/111195,lon:-80,acc:5,s});
const simulate=f=>{
 const t=now()-180;
 for(const [i,v] of [0,16,32,15,16].entries())f.accept(B,pt(i*90,t+i*5,v));
 return t;
};
test('Ingress checks peer and identity. Only admins or selected users have access',()=>{
 const f=make(),peer='172.30.32.2';
 const get=(id,ip=peer)=>identify(ip,{'x-remote-user-id':id},f);
 assert.equal(get(A),A);assert.equal(get(B),B);
 for(const id of [C,undefined,'',A+','+B,'admin'])assert.throws(()=>get(id));
 assert.throws(()=>get(A,'127.0.0.1'));
 assert.throws(()=>f.action(B,{type:'configure',settings:{}}));
 assert.equal(f.snapshot(B).setup,undefined);
 assert.throws(()=>f.action(C,{type:'route',uid:B,from:0,to:2}));
 assert.throws(()=>f.action(B,{type:'erase',uid:A}));
 f.setUsers(users.map(u=>({...u,is_active:u.id!==B})));
 assert.throws(()=>get(B));assert.equal(f.live[B].since,0);
});
test('Trip distance, events, speed threshold, screen wakes, role ownership and CSV source',()=>{
 const f=make(),t=simulate(f);
 for(const value of ['off','on'])f.state({entity_id:'binary_sensor.interactive',state:value,last_updated:new Date((t+20)*1000)});
 f.tick(t+330);
 const d=f.report(B,t,t+1)[0];
 assert.ok(Math.abs(d.metres-360)<1);assert.equal(d.paired,4);assert.equal(d.peak,32);
 assert.deepEqual(d.events.map(e=>e.kind),['acceleration','speed','acceleration','braking','screen']);
 assert.equal(f.route(B,t,t+20).length,5);
 assert.throws(()=>f.action(A,{type:'role',role:'driver',t}));
 f.action(B,{type:'role',role:'passenger',t});assert.equal(f.report(B,t,t+1)[0].role,'passenger');
});
test('Sparse and missing-speed fixes do not imply safe braking',()=>{
 const f=make(),t=now()-250;
 [0,1,2].forEach(i=>f.accept(B,pt(i*1000,t+i*90,null)));
 f.tick(t+500);const d=f.report(B,t,t+1)[0];assert.equal(d.sparse,2);assert.equal(d.paired,0);
 assert.equal(d.events.length,0);
});
test('Reject missing, stale, implausible, duplicate and out-of-order fixes',()=>{
 const t=now();const f=make();
 for(const v of [undefined,null,200,-1])assert.equal(fix({latitude:5,longitude:2,gps_accuracy:v},t),null);
 assert.equal(f.accept(B,pt(0,t-400)),false);
 assert.equal(f.accept(B,pt(0,t-1)),true);
 for(const p of [pt(0,t-2),pt(500,t),pt(1,t-1)])assert.equal(f.accept(B,p),false);
 assert.ok(distance(pt(0,0),pt(50,0))<51);
});
test('Zones use a margin and suppress initial arrival. Battery alerts are debounced',()=>{
 const f=make(),t=now()-50;
 assert.deepEqual(hits(pt(102,t),[zone],[zone.id]),[zone.id]);
 [0,100,135,70].forEach((x,i)=>f.accept(B,pt(x,t+i*10,1)));
 [15,14,10,22,15].forEach((v,i)=>f.battery(B,v,t+i));
 const feed=f.snapshot(A).feed;
 assert.equal(feed.filter(e=>e.kind==='battery').length,2);
 assert.deepEqual(feed.filter(e=>e.kind==='place').map(e=>e.body),['Arrived at Home','Left Home']);
});
test('Paused and revoked members stop recording. Timers, erasure and retention work',()=>{
 const f=make(),t=simulate(f);
 f.action(B,{type:'sharing',on:false,hour:true});
 assert.equal(f.live[B].last,null);assert.equal(f.accept(B,pt(0,now())),false);
 f.action(B,{type:'timer',minutes:15});f.tick(now()+901);
 assert.ok(f.snapshot(A).feed.find(e=>e.kind==='timer'));
 f.tick(now()+3601);assert.equal(f.sharing(B),true);
 f.action(B,{type:'erase',uid:B});assert.deepEqual(f.route(B,t,t+1000),[]);
 f.action(B,{type:'message',text:'hello'});f.prune(now()+8*86400);
 assert.deepEqual(f.snapshot(A).feed,[]);
 const c=structuredClone(f.cfg);c.people[B].allow=false;f.configure(c);
 assert.equal(f.access(B),false);assert.equal(f.live[B].until,0);
});
test('Trip candidates survive restarts. No trip for jitter or one GPS spike',()=>{
 const dir=mkdtempSync(join(tmpdir(),'kinway-'));const path=join(dir,'test.db');
 try{
 const f=make(path),t=simulate(f);f.db.close();
 const g=new Family(path);g.setUsers(users);g.tick(t+400);assert.equal(g.report(B,t,t+1).length,1);g.db.close();
 let d=null;
 for(let i=0;i<50;i++)d=step(d,pt(i%3,t+i),pt((i+1)%3,t+i+1),30,assert.fail);
 assert.equal(d,null);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('HA WS handshake, event handling, and notification privacy',async()=>{
 const f=make();let socket;
 class Fake{
  constructor(){socket=this;this.readyState=1;this.messages=[]}
  send(m){this.messages.push(JSON.parse(m))}
  close(){}
  receive(m){this.onmessage({data:JSON.stringify(m)})}
  reply(type,result){const {id}=this.messages.find(m=>m.type===type);this.receive({type:'result',success:true,result,id});return id}
 }
 const ha=connect(f,'fake',Fake,async()=>'/app/local_kinway');
 try{
 socket.receive({type:'auth_required'});socket.receive({type:'auth_ok'});
 const id=socket.reply('subscribe_events',null);socket.reply('config/auth/list',users);socket.reply('get_services',{notify:{[phone]:{}}});socket.reply('get_states',[]);
 assert.ok(ha.ready());
 socket.receive({type:'event',id,event:{data:{new_state:{entity_id:tracker,last_updated:new Date(),state:'home',attributes:{latitude:42,longitude:-80,gps_accuracy:10,speed:3}}}}});
 assert.equal(f.live[B].last.lat,42);
 f.action(A,{type:'push',on:true});
 f.action(B,{type:'message',text:'private test at secret address'});
 await new Promise(resolve=>setImmediate(resolve));
 const call=socket.messages.at(-1);
 assert.equal(call.service,phone);assert.equal(call.service_data.message,'Someone sent a family message.');
 assert.match(call.service_data.data.url,/^\/app\/local_kinway\/open\/[a-f0-9]{32}$/);
 assert.equal(call.service_data.data.url,call.service_data.data.clickAction);
 }finally{ha.stop()}
});
test('Offline raster MBTiles use TMS row numbering',()=>{
 const dir=mkdtempSync(join(tmpdir(),'kinway-')),path=join(dir,'map.mbtiles');
 const db=new DatabaseSync(path);
 db.exec("CREATE TABLE metadata(name,value);INSERT INTO metadata VALUES ('format','png');CREATE TABLE tiles(zoom_level,tile_column,tile_row,tile_data);INSERT INTO tiles VALUES(3,1,5,x'0102')");
 db.close();const map=offline(path);assert.equal(map.type,'image/png');assert.deepEqual([...map.image(3,1,2)],[1,2]);
 map.close();rmSync(dir,{recursive:true,force:true});
});
test('Only the owner of an opted-in target can request a phone update',()=>{
 const f=make(),sent=[];f.send=(...args)=>sent.push(args);
 const cfg=structuredClone(f.cfg);cfg.people[B].notify=phone;cfg.people[B].push=true;
 f.configure(cfg);
 assert.throws(()=>f.action(B,{type:'locate'}));
 f.action(B,{type:'push',on:true});
 assert.throws(()=>f.action(A,{type:'locate',uid:B}));
 f.action(B,{type:'locate'});assert.deepEqual(sent,[[phone,'locate']]);
 f.action(B,{type:'sharing',on:false});assert.throws(()=>f.action(B,{type:'locate'}));
});
test('Stale, timer and high speed alerts are emitted once per episode',()=>{
 const f=make();simulate(f);
 f.action(B,{type:'timer',minutes:15});
 f.tick(now()+930);f.tick(now()+950);
 for(const kind of ['stale','timer','speed'])assert.equal(f.snapshot(A).feed.filter(e=>e.kind===kind).length,1);
});
test('Real loopback requests cannot access ingress even with a user header',async()=>{
 const server=web(make(),{ready:()=>true,warning:()=>false});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
 for(const path of ['/','/state','/app.js','/action','/tile/0/0/0']){
 const r=await fetch('http://127.0.0.1:'+server.address().port+path,{headers:{'X-Remote-User-Id':A}});
 assert.equal(r.status,403);
 }
 }finally{server.close()}
});
