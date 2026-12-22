import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Family,now} from '../family.mjs';
import {transfers} from '../backup.mjs';
import {web} from '../http.mjs';
import {randomBytes} from 'node:crypto';
const A='a'.repeat(32),B='b'.repeat(32);
const users=[A,B].map((id,i)=>({id,is_active:true,is_owner:!i,name:'Example '+i}));
const password='Synthetic test passphrase';
function fixture(t,seed=false){
  const dir=mkdtempSync(join(tmpdir(),'kw-test-'));
  const path=join(dir,'kinway.sqlite'),base=join(dir,'transfers');
  const f=new Family(path);f.setUsers(users);
  const service=transfers(f,{installed:[{id:'ca-alberta'}]},base);
  t.after(()=>{service.close();f.db.close();rmSync(dir,{recursive:true,force:true})});
  if(seed){
    const tracker='device_tracker.example';
    f.catalog.trackers=[tracker];f.catalog.zones=[{id:'zone.house',name:'Home',lat:42,lon:-80,radius:100}];
    f.configure({days:120,units:'mi',limit:75,stale:15,zones:['zone.house'],people:{[B]:{tracker,allow:true}}});
    f.action(B,{type:'sharing',on:true});f.live[B].since=now()-600;
    const start=now()-200;
    for(let i=0;i<5;i++)f.accept(B,{lat:42+i*.001,lon:-80,t:start+i*5,acc:5,s:[12,30,12,15,18][i]});
    f.tick(now()+200);
    f.action(B,{type:'role',t:start,role:'driver'});
    f.action(B,{type:'message',text:'Synthetic private note 🌎\nSecond line'});
    f.action(B,{type:'timer',minutes:15});
  }
  return {f,path,base,call:(b,uid=A)=>service.handle(uid,b,()=>assert.ok(f.user(uid)?.admin))};
}
async function read(call,id,size){
  const chunks=[];
  for(let offset=0;offset<size;){
    const bytes=Buffer.from((await call({op:'read',id,offset})).data,'base64');
    chunks.push(bytes);offset+=bytes.length;
  }
  return Buffer.concat(chunks);
}
async function save({call}){
  const {id,size}=await call({op:'export',password});
  return read(call,id,size);
}
async function upload({call},buf,pass=password){
  const {id,chunk}=await call({op:'upload',size:buf.length});
  for(let offset=0;offset<buf.length;offset+=chunk)
    await call({op:'write',id,offset,data:buf.subarray(offset,offset+chunk).toString('base64')});
  return {id,preview:await call({op:'preview',id,password:pass})};
}
function records(f){
  return ['points','trips','feed'].map(t=>f.db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all());
}
test('Encrypted local to repository migration keeps routes, events, roles, feed, configuration and region names across restart',async t=>{
  const from=fixture(t,true),to=fixture(t);
  const old=to.f.alertLink(A,A,'test',now());
  const src=from.f.alertLink(A,A,'test',now());
  const file=await save(from);
  assert.ok(!file.includes('Synthetic private note'));
  assert.notDeepEqual(file,await save(from));
  const {id,preview}=await upload(to,file);
  assert.equal(preview.counts.trips,1);assert.equal(preview.counts.points,5);
  assert.deepEqual(preview.maps,['Alberta']);assert.equal(preview.recovery,undefined);
  assert.equal(to.f.access(B),false);
  await to.call({op:'restore',id,confirm:'RESTORE'});
  assert.equal(to.f.access(B),true);assert.equal(to.f.sharing(B),false);
  for(const id of [old,src])assert.throws(()=>to.f.openAlert(A,id),e=>e.status===404);
  assert.equal(from.f.openAlert(A,src).tab,'Settings');
  assert.equal(to.f.live[B].due,0);
  assert.deepEqual(to.f.cfg,from.f.cfg);
  assert.deepEqual(records(to.f),records(from.f));
  const f=new Family(to.path);
  try{
    assert.deepEqual(f.cfg,from.f.cfg);
    assert.deepEqual(records(f),records(from.f));
  }finally{f.db.close()}
  assert.deepEqual(readdirSync(to.base),[]);
  assert.equal(from.f.sharing(B),true);
});
test('Restore retains personal thresholds and alias without restoring event consent',async t=>{
  const source=fixture(t,true),to=fixture(t);
  const f=source.f;
  f.configure({...f.cfg,people:{[B]:{...f.cfg.people[B],alias:'one',limit:65,brake:4,accel:3}}});
  f.action(B,{type:'events',on:true});
  const {id}=await upload(to,await save(source));
  await to.call({op:'restore',id,confirm:'RESTORE'});
  assert.deepEqual(to.f.cfg.people[B],{...source.f.cfg.people[B],events:false});
  assert.equal(to.f.sharing(B),false);
});
test('Per-member notification choices and phone opt-in survive a backup round trip',async t=>{
  const source=fixture(t,true),to=fixture(t);
  source.f.catalog.mobile=['mobile_app_example'];
  const cfg=structuredClone(source.f.cfg);
  cfg.people[A].notify='mobile_app_example';source.f.configure(cfg);
  const alerts={detail:'activity',members:{
    [A]:{topics:['timer'],arrived:[],departed:[]},
    [B]:{topics:['trip','help'],arrived:[],departed:['zone.house']}
  }};
  source.f.action(A,{type:'notifications',on:true,alerts,target:'mobile_app_example'});
  const {id}=await upload(to,await save(source));
  await to.call({op:'restore',id,confirm:'RESTORE'});
  assert.deepEqual(to.f.cfg.people[A].alerts,alerts);assert.equal(to.f.cfg.people[A].push,true);
});
test('Reject wrong password, tampering, truncation, unrelated household or a changed administrator',async t=>{
  const source=fixture(t,true),to=fixture(t,true),file=await save(source);
  const before=records(to.f);
  await assert.rejects(upload(to,file,'not the same password'),/password/);
  const bad=Buffer.from(file);bad[45]^=2;
  await assert.rejects(upload(to,bad),/damaged/);
  await assert.rejects(upload(to,file.subarray(0,-1)),/damaged/);
  to.f.setUsers([{id:B,is_active:true,is_owner:true}]);
  const wrong={call:b=>to.call(b,B)};
  await assert.rejects(upload(wrong,file),/household/);
  assert.deepEqual(records(to.f),before);assert.deepEqual(readdirSync(to.base),[]);
});
test('Protect existing data with recovery download, explicit confirmation and rollback on SQLite failure',async t=>{
  const source=fixture(t,true),to=fixture(t,true),file=await save(source);
  to.f.emit(B,'message','Keep this if the transaction fails');
  const before=records(to.f);
  const {id,preview}=await upload(to,file);
  const commit={op:'restore',id,confirm:'RESTORE',saved:true};
  await assert.rejects(to.call(commit),/Save the current/);
  const next=await upload(to,file);commit.id=next.id;
  const copy=await read(to.call,next.id,next.preview.recovery.size);
  const other=fixture(t);
  const check=await upload(other,copy);
  await other.call({op:'restore',id:check.id,confirm:'RESTORE'});
  assert.deepEqual(records(other.f),before);
  to.f.db.exec("CREATE TRIGGER fail BEFORE INSERT ON trips BEGIN SELECT RAISE(ABORT,'test'); END");
  await assert.rejects(to.call(commit),/Could not transfer/);
  assert.deepEqual(records(to.f),before);
  assert.deepEqual(readdirSync(to.base),[]);
});
test('Preview, cancel and invalid confirmation do not change live data. Only the requesting admin can commit.',async t=>{
  const source=fixture(t,true),to=fixture(t),file=await save(source);
  const {id}=await upload(to,file);
  await assert.rejects(to.call({op:'restore',id,confirm:'yes'}),/RESTORE/);
  const next=await upload(to,file);
  to.f.setUsers(users.map(u=>({...u,is_owner:true})));
  await assert.rejects(to.call({op:'restore',id:next.id,confirm:'RESTORE'},B),/expired/);
  await assert.rejects(to.call({op:'restore',id:next.id,confirm:'RESTORE'}),/changed/);
  const last=await upload(to,file);
  await to.call({op:'cancel',id:last.id});
  assert.deepEqual(records(to.f),[[],[],[]]);
  assert.deepEqual(readdirSync(to.base),[]);
});
test('Backup endpoint requires ingress admin, CSRF header and JSON',async t=>{
  const {f}=fixture(t,true);
  const server=web(f,{ready:()=>true});
  server.prependListener('request',req=>{
    Object.defineProperty(req.socket,'remoteAddress',{value:'172.30.32.2',configurable:true});
    req.headers['x-remote-user-id']=req.headers['x-fixture-user'];
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const post=(uid,key='1',type='application/json')=>fetch('http://127.0.0.1:'+server.address().port+'/backup',
    {method:'POST',headers:{'x-fixture-user':uid,'x-kinway':key,'content-type':type},body:JSON.stringify({op:'export',password})});
  assert.equal((await post(B)).status,403);
  assert.equal((await post(A,'')).status,400);
  assert.equal((await post(A,'1','text/plain')).status,400);
  const r=await post(A);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
});
test('Chunked transfers preserve a large feed and close active drives without duplicate alerts',async t=>{
  const from=fixture(t,true),to=fixture(t);
  const insert=from.f.db.prepare("INSERT INTO feed VALUES (?,?,'message',?)");
  from.f.db.exec('BEGIN');
  for(let i=0;i<2100;i++)insert.run(B,now(),randomBytes(280).toString('base64'));
  from.f.db.exec('COMMIT');
  const start=now()-20;
  for(let i=0;i<4;i++)from.f.accept(B,{lat:42.005+i*.001,lon:-80,t:start+i*5,acc:5,s:20});
  assert.equal(from.f.live[B].drive.valid,true);
  const file=await save(from);
  assert.ok(file.length>384*1024);
  const {id,preview}=await upload(to,file);
  assert.equal(preview.finished,1);
  await to.call({op:'restore',id,confirm:'RESTORE'});
  assert.deepEqual(records(to.f)[2],records(from.f)[2]);
  const active=from.f.live[B].drive;
  assert.deepEqual(to.f.report(B,active.start,active.start+1),[active]);
});
test('Destination changes between preview and restore cannot be silently overwritten',async t=>{
  const from=fixture(t,true),to=fixture(t,true);
  const {id,preview}=await upload(to,await save(from));
  await read(to.call,id,preview.recovery.size);
  to.f.emit(B,'message','Just received');
  const after=records(to.f);
  await assert.rejects(to.call({op:'restore',id,confirm:'RESTORE',saved:true}),/changed/);
  assert.deepEqual(records(to.f),after);
});
