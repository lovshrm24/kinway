import test from 'node:test';
import assert from 'node:assert/strict';
import {Family,now} from '../family.mjs';
import {publishEvent} from '../home.mjs';
import '../public/streets.js';
const {assess,periods,locate,summarize}=KinwayMetrics;
const A='a'.repeat(32),B='b'.repeat(32),C='c'.repeat(32);
const tracker='device_tracker.example';
const example={role:'driver',start:100,end:200,metres:1500,segments:20,paired:20,pairedSeconds:100,sparse:0,
  events:['speed','acceleration','braking','screen'].map(kind=>({kind}))};
function home(t){
  const f=new Family(':memory:');t.after(()=>f.db.close());
  f.setUsers([A,B,C].map((id,i)=>({id,name:'Member '+i,is_owner:!i,is_active:true})));
  f.catalog.trackers=[tracker];
  f.catalog.zones=[{id:'zone.school',name:'School',lat:45,lon:-80,radius:90}];
  f.configure({days:60,limit:110,stale:60,units:'km',zones:['zone.school'],
    people:{[B]:{tracker,allow:true,limit:60,brake:2,accel:2,alias:'one',events:true}}});
  f.action(B,{type:'sharing',on:true});
  f.live[B].since=now()-300;
  return f;
}
test('Driving score, coverage gating, exclusion and distance weighting',()=>{
  assert.equal(assess(example).score,82);
  assert.equal(assess(example).quality,'High');
  for(const change of [{sparse:2},{paired:9},{pairedSeconds:69},{role:'passenger'},{metres:350},{end:120}])
    assert.equal(assess({...example,...change}).score,null);
  assert.equal(assess({...example,events:Array(20).fill({kind:'speed'})}).score,0);
  const result=summarize([example,{...example,events:[],metres:3000},{...example,role:'passenger'}]);
  assert.equal(result.n,2);assert.equal(result.score,94);assert.equal(result.events,3);
});
test('Calendar buckets are contiguous across leap day, weeks and retention cutoff',()=>{
  const until=+new Date(2024,2,2,12)/1000;
  for(const mode of ['day','week','month']){
    const rows=periods(mode,until,100);
    assert.equal(rows[0].to,until);assert.equal(rows[0].partial,true);
    assert.ok(rows.at(-1).from>=until-100*86400);
    for(let i=1;i<rows.length;i++)assert.equal(rows[i].to,rows[i-1].from);
    if(mode==='week')assert.equal(new Date(rows[0].start*1000).getDay(),1);
    if(mode==='month')assert.equal(new Date(rows[1].start*1000).getMonth(),1);
  }
});
test('Replay interpolates between nearby fixes and leaves long gaps empty',()=>{
  const points=[{t:1,lat:5,lon:3},{t:11,lat:6,lon:4},{t:55,lat:7,lon:5}];
  assert.equal(locate(points,6).lat,5.5);
  assert.equal(locate(points,55).lon,5);
  for(const t of [0,12,54,56])assert.equal(locate(points,t),null);
});
test('Explicit speed tags, mph conversion, unsupported rules and ambiguous parallel roads',()=>{
  const {limit,roadAt}=KinwayStreets;
  assert.equal(limit({maxspeed:'30 mph'}),30*1.609344);
  assert.equal(limit({maxspeed:60}),60);
  assert.equal(limit({maxspeed:'50 km/h'}),50);
  for(const bad of [{maxspeed:'DE:urban'},{maxspeed:'50;90'},{maxspeed:'none'},
     {maxspeed:'50','maxspeed:conditional':'30 @ (wet)'},{maxspeed:50,'maxspeed:backward':30}])
    assert.equal(limit(bad),null);
  const p={lat:0,lon:0,acc:4},r={key:'streets',rank:3,kind:'secondary',name:'Main',limit:50,paths:[[0,0,1,0]]};
  assert.equal(roadAt(p,[r],14).limit,50);
  assert.equal(roadAt(p,[r,{...r,limit:45}],14),null);
  assert.equal(roadAt({...p,acc:80},[r],14),null);
});
test('Only member opt-in publishes place, low battery, threshold events and completed trip summaries',t=>{
  const f=home(t),messages=[],start=now()-90;
  f.publish=v=>messages.push(v);
  assert.equal(f.cfg.people[B].events,false);
  f.battery(B,9,start-2);assert.deepEqual(messages,[]);
  f.action(B,{type:'events',on:true});
  for(const [i,v] of [12,10,9,8,7].entries())f.battery(B,v,start+i);
  assert.deepEqual(messages,[{member:'one',kind:'battery_low',percent:9}]);
  for(let i=0;i<16;i++)f.accept(B,{lat:45+(i-2)*.001,lon:-80,t:start+i*5,s:i===2?21:10,acc:5});
  f.tick(start+400);
  for(const kind of ['arrived','departed','speed','acceleration','braking','trip_ended'])
    assert.equal(messages.filter(m=>m.kind===kind).length,1,kind);
  assert.equal(messages.find(m=>m.kind==='arrived').zone,'zone.school');
  assert.doesNotMatch(JSON.stringify(messages),/latitude|longitude|device_tracker|School|Member|bbbbbbbb/);
  const trip=f.report(B,start,start+100)[0];
  assert.equal(trip.limit,60/3.6);assert.equal(trip.brake,2);assert.equal(trip.accel,2);
  assert.equal(messages.at(-1).score,82);
  const rows=[{from:start,to:start+100}];
  assert.equal(f.action(A,{type:'compare',uid:B,rows})[0].score,82);
  assert.throws(()=>f.action(A,{type:'compare',uid:C,rows}));
  assert.throws(()=>f.action(A,{type:'compare',rows:[...rows,...rows]}));
  f.action(B,{type:'sharing',on:false});f.automation(B,'speed');
  assert.equal(messages.at(-1).kind,'trip_ended');
});
test('Threshold edits validate before applying and alias changes revoke event consent',t=>{
  const f=home(t);f.action(B,{type:'events',on:true});
  const edit=p=>f.configure({...f.cfg,people:{[B]:{...f.cfg.people[B],...p}}});
  for(const p of [{brake:-3},{accel:'4'},{limit:500},{alias:'private name'}])assert.throws(()=>edit(p));
  assert.equal(f.sharing(B),true);
  edit({limit:70});assert.equal(f.cfg.people[B].events,true);
  edit({alias:'two'});assert.equal(f.cfg.people[B].events,false);
});
test('Home Assistant event delivery stays on the Supervisor Core proxy and rejects redirects/errors',async()=>{
  const payload={member:'one',kind:'battery_low',percent:8};
  await publishEvent('fake',payload,async(url,options)=>{
    assert.equal(url,'http://supervisor/core/api/events/kinway_event');
    assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
    assert.deepEqual(JSON.parse(options.body),payload);
    return new Response('{}');
  });
  await assert.rejects(publishEvent('fake',payload,async()=>new Response('',{status:403})));
});
