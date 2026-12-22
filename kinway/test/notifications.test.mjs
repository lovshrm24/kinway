import test from 'node:test';
import assert from 'node:assert/strict';
import {Family,now} from '../family.mjs';
import {blank,validAlerts} from '../notifications.mjs';

const [A,B,C,D]=['a','b','c','d'].map(c=>c.repeat(32));
const phone='mobile_app_receiver',second='mobile_app_another';
const home='zone.home',school='zone.school';
const rule=(topics=[],arrived=[],departed=[])=>({topics,arrived,departed});
const users=[A,B,C,D].map((id,i)=>({id,name:['Alex','Bao','Cleo','Dev'][i],is_owner:!i,is_active:true}));
function house(t){
  const sent=[],f=new Family(':memory:',(target,kind,text)=>sent.push({target,kind,text}));
  t.after(()=>f.db.close());
  f.setUsers(users);f.catalog.mobile=[phone,second];
  f.catalog.trackers=['device_tracker.b','device_tracker.c'];
  f.catalog.zones=[home,school].map((id,i)=>({id,name:i?'School':'Home',lat:45+.004*i,lon:-80,radius:75}));
  f.configure({...f.cfg,zones:[home,school],people:{[A]:{notify:phone},[B]:{allow:true,tracker:'device_tracker.b'},
    [C]:{allow:true,tracker:'device_tracker.c',notify:second}}});
  f.action(B,{type:'sharing',on:true});f.live[B].since=now()-300;
  const save=(uid,byMember,detail='private',on=true)=>f.action(uid,{
    type:'notifications',target:f.cfg.people[uid].notify,on,
    alerts:{detail,members:{[A]:blank(),[B]:blank(),[C]:blank(),...byMember}}
  });
  return {f,sent,save};
}
test('School arrivals, home departures and drive completions work with no automation alias or blueprint',t=>{
  const {f,sent,save}=house(t);
  save(A,{[B]:rule(['trip'],[school],[home])},'full');
  save(C,{[B]:rule([],[home],[school])},'activity');
  const when=now()-90;
  for(const [i,x] of [0,1,2,3,4,4,3,2,1,0].entries()){
    f.accept(B,{lat:45+.001*x,lon:-80,t:when+5*i,s:20,acc:5});
  }
  f.tick(now()+320);
  assert.deepEqual(sent.filter(s=>s.target===phone).map(s=>s.kind),['departed','arrived','trip']);
  assert.deepEqual(sent.filter(s=>s.target===second).map(s=>s.kind),['departed','arrived']);
  assert.match(sent[0].text,/Bao left home/);
  assert.match(sent[1].text,/arrived at School/);
  assert.match(sent.at(-1).text,/finished a drive.*km.*Peak/);
  assert.doesNotMatch(sent.find(s=>s.target===second).text,/Bao|School|Home/);
  assert.equal(f.snapshot(A).feed.filter(item=>item.kind==='place').length,4);
  assert.equal(f.cfg.people[B].alias,undefined);
});
test('Recipients only get selected topics and private notices never include message bodies',t=>{
  const {f,sent,save}=house(t);
  save(A,{[B]:rule(['message','timer','help'])});
  save(C,{[B]:rule(['message','check'])},'full');
  f.action(B,{type:'message',text:'exact address'});
  f.action(B,{type:'help'});f.action(B,{type:'check'});
  f.action(C,{type:'message',text:'other member'});
  f.emit(B,'timer','overdue');
  assert.deepEqual(sent.filter(s=>s.target===phone).map(s=>s.kind),['message','help','timer']);
  assert.deepEqual(sent.filter(s=>s.target===phone).map(s=>s.text),
    ['Someone sent a family message.','Someone asked for help. Please contact them now.','Someone missed a scheduled check-in.']);
  assert.deepEqual(sent.filter(s=>s.target===second).map(s=>s.kind),['message','check']);
  assert.doesNotMatch(JSON.stringify(sent),/exact address|other member/);
  f.action(A,{type:'push',on:false});f.action(B,{type:'help'});
  assert.equal(sent.length,5);
  assert.equal(f.snapshot(A).alerts.members[B].topics.length,3);
});
test('Battery levels are independent and driving alerts are sent when the drive qualifies',t=>{
  const {f,sent,save}=house(t);
  save(A,{[B]:rule(['battery_low','start','speed','acceleration','braking'])});
  save(C,{[B]:rule(['battery'])});
  const start=now()-60;
  for(const [i,v] of [18,15,12,10,9,8].entries())f.battery(B,v,start+i);
  assert.deepEqual(sent.map(s=>s.kind),['battery','battery_low']);
  for(const [i,s] of [2,18,34,14,15].entries())
    f.accept(B,{lat:45+.001*i,lon:-80,t:start+5*i,s,acc:5});
  for(const k of ['speed','start','braking'])assert.equal(sent.filter(s=>s.kind===k).length,1);
  assert.equal(sent.filter(s=>s.kind==='acceleration').length,2);
});
test('No settings injection, stale targets, invalid zone lists or cross-account preference reads',t=>{
  const {f,sent,save}=house(t);
  save(C,{[B]:rule(['help'],[school])},'full');
  const expected=structuredClone(f.cfg.people[C].alerts);
  const cfg=structuredClone(f.cfg);
  cfg.people[C].alerts={detail:'private',members:{}};
  f.configure(cfg);f.reload();
  assert.deepEqual(f.cfg.people[C].alerts,expected);
  assert.equal(f.snapshot(A).setup.people[C].alerts,undefined);
  assert.equal(f.snapshot(B).alerts.members[B].topics.length,0);
  for(const data of [{[D]:blank()},{[B]:rule(['invented'])},{[B]:rule([],['zone.secret'])}])
    assert.throws(()=>save(C,data));
  assert.equal(validAlerts({detail:'full',members:{[B]:rule(['battery','battery_low'])}}),false);
  assert.throws(()=>f.action(C,{type:'notifications',target:phone,on:true,alerts:expected}));
  assert.throws(()=>save(D,{}));
  const changed=structuredClone(f.cfg);changed.people[C].notify=phone;
  f.configure(changed);
  assert.equal(f.cfg.people[C].push,false);
  assert.equal(f.cfg.people[C].alerts.detail,'private');
  f.action(B,{type:'help'});assert.equal(sent.length,0);
});
test('Earlier versions keep their alert selection until customization. New members stay muted after saving.',t=>{
  const {f,sent,save}=house(t);
  f.action(A,{type:'push',on:true});
  f.emit(B,'help','urgent');f.notify(B,'start',now());
  assert.deepEqual(sent,[{target:phone,kind:'help',text:'Someone asked for help. Please contact them now.'}]);
  assert.deepEqual(f.snapshot(A).alerts.members[B].departed,[home,school]);
  save(A,{[B]:rule(['help'])});
  const cfg=structuredClone(f.cfg);cfg.people[D].allow=true;
  f.configure(cfg);
  f.emit(D,'help','urgent');f.emit(B,'help','old',now()-121);
  assert.equal(sent.length,1);
  assert.deepEqual(f.snapshot(A).alerts.members[D],blank());
});
