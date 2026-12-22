import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Family,now} from '../family.mjs';
import {notificationText} from '../notifications.mjs';

const [A,B,C]=['a','b','c'].map(c=>c.repeat(32));
const users=[A,B,C].map((id,i)=>({id,name:['Alex','Sam','Pat'][i],is_active:true,is_owner:!i}));
const target='mobile_app_example',school='zone.school';
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'kinway-links-')),db=join(dir,'home.sqlite'),sent=[];
  let f;
  function restart(){
    f?.db.close();f=new Family(db,(phone,kind,text,id)=>sent.push({phone,kind,text,id}));
    f.setUsers(users);return f;
  }
  restart();t.after(()=>{f.db.close();rmSync(dir,{recursive:true,force:true})});
  f.catalog.zones=[{id:school,name:'School',lat:45,lon:-72,radius:75}];
  f.catalog.trackers=['device_tracker.b'];f.catalog.mobile=[target];
  f.configure({...f.cfg,zones:[school],people:{[A]:{notify:target},[B]:{allow:true,tracker:'device_tracker.b'},[C]:{allow:true}}});
  f.action(B,{type:'sharing',on:true});f.live[B].since=now()-500;
  f.action(A,{type:'push',on:true});
  const alerts=structuredClone(f.snapshot(A).alerts);
  alerts.members[B].topics.push('start','braking','acceleration');
  f.action(A,{type:'notifications',on:true,target,alerts});
  const open=(id,as=A)=>f.action(as,{type:'openAlert',id});
  return {f,sent,open,restart};
}
test('Default messages describe the purpose without account names, custom zones or message text',()=>{
  const msg=(kind,info={})=>notificationText('private',kind,'Alex',info,'km');
  assert.equal(msg('arrived',{zone:'zone.home',place:'12 Example St'}),'Someone arrived home.');
  assert.equal(msg('departed',{zone:'zone.home'}),'Someone left home.');
  assert.equal(msg('trip'),'Someone finished a drive.');
  assert.match(msg('check',{check:'set'}),/started a check-in timer/);
  assert.match(msg('check',{check:'cancel'}),/cancelled/);
  for(const kind of ['arrived','departed','start','trip','help','timer','check','message','braking','speed','acceleration','battery','battery_low','stale']){
    const text=msg(kind,{place:'School',body:'secret'});
    assert.doesNotMatch(text,/undefined|Alex|School|secret|Open Kinway/i);
  }
  assert.equal(notificationText('full','arrived','Alex',{zone:school,place:'School'}),'Alex arrived at School.');
});
test('A tap resolves the exact drive across restart, outside the normal report period and after a newer trip',t=>{
  const {f,sent,open,restart}=setup(t);
  const start=now()-8*86400;
  const d={valid:true,start,end:start+200,metres:1300,peak:15,role:'driver',events:[],to:'Test zone'};
  f.finish(B,d);
  const link=sent[0].id;
  assert.match(link,/^[a-f0-9]{32}$/);
  f.finish(B,{...d,start:now()-300,end:now()-100,metres:2500});
  assert.notEqual(sent[1].id,link);
  const after=restart();
  assert.equal(open(link).tab,'History');
  assert.deepEqual(open(link).trip,{...d,uid:B});
  assert.throws(()=>open(link,C),e=>e.status===404);
  assert.throws(()=>open('bad'),e=>e.status===404);
  after.setUsers([users[0],users[2]]);
  assert.throws(()=>open(link),e=>e.status===404);
});
test('Driving event links follow the original drive from the live map to the saved report',t=>{
  const {f,sent,open}=setup(t),start=now()-80;
  for(const [i,s] of [3,19,34,14,14].entries())
    f.accept(B,{lat:45+.001*i,lon:-72,t:start+i*5,acc:5,s});
  const event=sent.find(n=>n.kind==='braking'),place=sent.find(n=>n.kind==='departed');
  assert.equal(open(event.id).tab,'Map');assert.equal(open(event.id).active,true);
  assert.equal(open(place.id).tab,'History');assert.equal(open(place.id).entry.body,'Left School');
  f.tick(now()+350);
  assert.equal(open(event.id).trip.start,start);
  assert.equal(open(event.id).t,start+15);
  assert.equal(open(sent.find(n=>n.kind==='start').id).trip.start,start);
  assert.equal(open(sent.find(n=>n.kind==='trip').id).trip.start,start);
});
test('Family links distinguish same-second messages. Erasure, pruning and revocation invalidate links.',t=>{
  const {f,sent,open}=setup(t);
  f.emit(B,'message','One');f.emit(B,'message','Two');
  assert.equal(open(sent[0].id).entry.body,'One');
  assert.equal(open(sent[1].id).entry.body,'Two');
  assert.equal(open(sent[0].id).tab,'Family');
  f.emit(B,'battery','Battery at 14%');
  assert.equal(open(sent[2].id).tab,'Map');
  f.erase(B);assert.throws(()=>open(sent[0].id));
  const testId=f.alertLink(A,A,'test',now());
  assert.equal(open(testId).tab,'Settings');
  f.prune(now()+31*86400);
  assert.throws(()=>open(testId));
  f.emit(B,'help','Help');const help=sent.at(-1).id;
  f.setUsers(users.slice(1));assert.throws(()=>open(help),e=>e.status===403);
});
