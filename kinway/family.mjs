import './public/metrics.js';
import {validAlerts,permitted,choices,notificationText} from './notifications.mjs';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {distance,fix,hits,step,gap,parked} from './drive.mjs';

export const now=()=>Math.floor(Date.now()/1000);
export function check(ok,message='Invalid request',status=400){
  if(!ok) throw Object.assign(new Error(message),{status});
}
export function validProfile(p){
  const range=(v,a,b)=>v==null||Number.isFinite(v)&&v>=a&&v<=b;
  return validAlerts(p.alerts)&&range(p.limit,20,250)&&range(p.accel,1,10)&&range(p.brake,1,10)&&
    (p.alias==null||p.alias===''||typeof p.alias==='string'&&/^[a-z][a-z0-9_]{0,31}$/.test(p.alias))&&
    (p.events==null||typeof p.events==='boolean')&&(!p.events||!!p.alias);
}
const initial=()=>({days:30,limit:110,units:'km',zones:[],people:{},stale:60});
const empty=()=>({since:0,until:0,inside:null,battery:null,screen:null,drive:null,
  last:null,low:false,stale:false,due:0});
export class Family {
  constructor(path,send=()=>{}){
    this.send=send;
    this.users=[]; this.catalog={trackers:[],sensors:[],screens:[],zones:[],mobile:[]};
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY,v TEXT);
    CREATE TABLE IF NOT EXISTS points (uid TEXT,t INTEGER,lat REAL,lon REAL,acc REAL,s REAL,place TEXT,PRIMARY KEY(uid,t));
    CREATE TABLE IF NOT EXISTS trips (uid TEXT,t INTEGER,v TEXT,PRIMARY KEY(uid,t));
    CREATE TABLE IF NOT EXISTS feed (uid TEXT,t INTEGER,kind TEXT,body TEXT);
    CREATE TABLE IF NOT EXISTS alert_links(
      id TEXT PRIMARY KEY,recipient TEXT,source TEXT,kind TEXT,t INTEGER,trip_start INTEGER,feed_row INTEGER);
    CREATE INDEX IF NOT EXISTS alert_time ON alert_links(t);
    CREATE INDEX IF NOT EXISTS feed_t ON feed(t);`);
    this.reload();
  }
  reload(){
    this.cfg=this.read('family')||initial();
    this.live={};
    for(const uid in this.cfg.people) this.live[uid]=this.read(uid)||empty();
  }
  read(k){const r=this.db.prepare('SELECT v FROM settings WHERE k=?').get(k);return r&&JSON.parse(r.v)}
  put(k,v){this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k,JSON.stringify(v))}
  persist(uid){this.put(uid,this.live[uid])}
  user(uid){return this.users.find(u=>u.id===uid)}
  access(uid){return !!(this.user(uid)&&(this.user(uid).admin||this.cfg.people[uid]?.allow))}
  sharing(uid){return !!(this.access(uid)&&this.live[uid]?.since)}
  name(uid){return this.user(uid)?.name||'Former member'}
  setUsers(list){
    this.users=list.filter(u=>u.is_active&&!u.system_generated&&/^[a-f0-9]{32}$/.test(u.id))
      .map(u=>({id:u.id,name:String(u.name||'User'),admin:!!(u.is_owner||u.group_ids?.includes('system-admin'))}));
    for(const uid of Object.keys(this.live)) if(!this.access(uid) && (this.live[uid].since||this.live[uid].due)) this.pause(uid);
  }
  members(){return this.users.filter(u=>this.access(u.id))}
  // A notification carries only a random reference. Access is checked again on every tap.
  alertLink(recipient,source,kind,t,info={}){
    const id=randomBytes(16).toString('hex');
    const start=info.drive?.start??null;
    this.db.prepare('INSERT INTO alert_links VALUES (?,?,?,?,?,?,?)')
      .run(id,recipient,source,kind,t,start,info.feedRow??null);
    return id;
  }
  openAlert(uid,id){
    const missing='This notification is no longer available for this account.';
    check(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),missing,404);
    const link=this.db.prepare('SELECT * FROM alert_links WHERE id=? AND recipient=? AND t>=?')
      .get(id,uid,now()-this.cfg.days*86400);
    check(link&&this.access(uid)&&this.access(link.source),missing,404);
    const {source,kind,t,trip_start:start,feed_row:row}=link;
    const out={uid:source,kind,t};
    if(kind==='test')return {...out,tab:'Settings'};
    if(start!=null){
      const drive=this.report(source,start,start+1)[0];
      if(drive)return {...out,tab:'History',trip:{...drive,uid:source}};
      const live=this.live[source]?.drive;
      check(this.sharing(source)&&live?.valid&&live.start===start,missing,404);
      return {...out,tab:'Map',active:true};
    }
    if(['battery','battery_low','stale'].includes(kind))return {...out,tab:'Map'};
    const entry=this.db.prepare('SELECT * FROM feed WHERE rowid=? AND uid=? AND t=?').get(row,source,t);
    check(entry,missing,404);
    return {...out,tab:entry.kind==='place'?'History':'Family',entry};
  }
  notify(uid,kind,t,info={}){
    if(!this.access(uid)||now()-t>=120)return;
    for(const u of this.members()){
      const p=this.cfg.people[u.id];
      if(!permitted(p,u.id,uid,kind,info.zone))continue;
      const text=notificationText(p.alerts?.detail,kind,this.name(uid),info,this.cfg.units);
      this.send(p.notify,kind,text,this.alertLink(u.id,uid,kind,t,info));
    }
  }
  emit(uid,kind,body,t=now(),info={}){
    const entry=this.db.prepare('INSERT INTO feed VALUES (?,?,?,?)').run(uid,t,kind,body);
    if(!info.silent)this.notify(uid,info.direction||kind,t,{...info,feedRow:entry.lastInsertRowid});
  }
  automation(uid,kind,details={}){
    const p=this.cfg.people[uid];
    if(!this.sharing(uid)||!p?.events||!p.alias)return;
    this.publish?.({kind,member:p.alias,...details});
  }
  finish(uid,d,publish=true){
    if(!d?.valid)return;
    this.db.prepare('INSERT OR REPLACE INTO trips VALUES (?,?,?)').run(uid,d.start,JSON.stringify(d));
    const a=KinwayMetrics.assess(d);
    if(publish)this.automation(uid,'trip_ended',{distance_km:+(d.metres/1000).toFixed(2),duration_s:d.end-d.start,
      peak_kmh:Math.round(d.peak*3.6),score:a.score,gps:a.quality,...a.counts});
    this.emit(uid,'trip','Trip ended'+(d.to?' near '+d.to:''),now(),{drive:d,score:a.score,silent:!publish});
  }
  pause(uid,until=0){
    const l=this.live[uid];
    if(l.drive?.valid) this.finish(uid,l.drive,false);
    this.live[uid]={...empty(),until,due:this.access(uid)?l.due:0};
    this.persist(uid);
  }
  erase(uid){
    this.db.exec('BEGIN');
    try{
      for(const table of ['points','trips','feed'])this.db.prepare('DELETE FROM '+table+' WHERE uid=?').run(uid);
      this.db.prepare('DELETE FROM alert_links WHERE source=? OR recipient=?').run(uid,uid);
      this.live[uid]=empty();this.persist(uid);
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e}
  }
  configure(c){
    const {days,limit,units,stale,zones,people}=c;
    check(Number.isInteger(days)&&days>=1&&days<=365&&Number.isFinite(limit)&&limit>=20&&limit<=250&&
      ['km','mi'].includes(units)&&Number.isInteger(stale)&&stale>=5&&stale<=1440,'Check report settings.');
    check(Array.isArray(zones)&&zones.every(z=>this.catalog.zones.some(a=>a.id===z)));
    check(people&&typeof people==='object');
    const next={},aliases=new Set(),trackers=new Set();
    for(const u of this.users){
      const id=u.id,p=people[id]||{},old=this.cfg.people[id]||{};
      const m=next[id]={allow:u.admin?false:!!p.allow,push:!!old.push};
      if(old.alerts)m.alerts=old.alerts;
      for(const [key,list] of Object.entries({tracker:'trackers',battery:'sensors',screen:'screens',notify:'mobile'})){
        const v=p[key]||'';
        check(!v||this.catalog[list].includes(v)||old[key]===v,'Unknown phone or sensor.');
        m[key]=v;
      }
      if(m.tracker){
        check(!trackers.has(m.tracker),'Assign each phone to just one person.');
        trackers.add(m.tracker);
      }
      for(const key of ['limit','accel','brake','alias'])if(p[key]!=null&&p[key]!=='')m[key]=p[key];
      check(validProfile(m),'Check individual driving thresholds and event aliases.');
      if(m.alias){
        check(!aliases.has(m.alias),'Choose a different automation alias for each member.');
        aliases.add(m.alias);
        m.events=!!(old.events&&old.alias===m.alias&&old.tracker===m.tracker&&
          old.battery===m.battery&&old.screen===m.screen&&(m.allow||u.admin));
      }
    }
    for(const u of this.users){
      const id=u.id,m=next[id],old=this.cfg.people[id]||{};
      if(!this.live[id])this.live[id]=empty();
      if(old.tracker!==m.tracker||old.screen!==m.screen||old.battery!==m.battery||
         !(m.allow||u.admin)) this.pause(id);
      if(!m.allow&&!u.admin){this.live[id].due=0;this.live[id].until=0;m.push=false}
      if(old.notify!==m.notify){
        m.push=false;
        if(m.alerts)m.alerts={...m.alerts,detail:'private'};
      }
      this.live[id].inside=null;
      this.persist(id);
    }
    // Disable deleted accounts. Never silently reinstate an old consent.
    for(const id of Object.keys(this.live))if(!next[id])this.pause(id);
    this.cfg={days,limit,units,stale,zones:[...new Set(zones)],people:next};
    this.put('family',this.cfg); this.prune();
  }
  get zones(){return this.catalog.zones.filter(z=>this.cfg.zones.includes(z.id))}
  accept(uid,p){
    const l=this.live[uid];
    if(!p||!this.sharing(uid)||p.t<l.since||p.t>now()+10||p.t<now()-gap)return false;
    const a=l.last;
    if(a && (p.t<=a.t || (p.t-a.t<=gap && distance(a,p)/(p.t-a.t)>75)))return false;
    const zones=this.zones,inside=hits(p,zones,l.inside||[]);
    p.place=zones.find(z=>z.id===inside[0])?.name||'';
    if(l.inside) for(const z of zones){
      const is=inside.includes(z.id);
      if(is!==l.inside.includes(z.id)){
          this.emit(uid,'place',(is?'Arrived at ':'Left ')+z.name,p.t,{direction:is?'arrived':'departed',zone:z.id,place:z.name});
          if(now()-p.t<120)this.automation(uid,is?'arrived':'departed',{zone:z.id});
        }
    }
    l.inside=inside;
    const previous=l.drive?.valid?l.drive:null;
    const previousCount=previous?.events.length||0,profile=this.cfg.people[uid];
    l.drive=step(l.drive,a,p,(profile.limit??this.cfg.limit)/3.6,d=>this.finish(uid,d),profile);
    const before=previous&&previous===l.drive?previousCount:0;
    if(l.drive?.valid&&now()-p.t<120){
      if(previous!==l.drive)this.notify(uid,'start',p.t,{drive:l.drive});
      for(const e of l.drive.events.slice(before))if(now()-e.t<120&&e.kind!=='screen'){
        if(e.kind==='braking'||e.kind==='acceleration')this.notify(uid,e.kind,e.t,{drive:l.drive});
        this.automation(uid,e.kind,e.kind==='speed'?{speed_kmh:Math.round(e.value*3.6)}:{change_ms2:+e.value.toFixed(2)});
      }
    }
    const speedEvent=l.drive?.valid&&l.drive.events.slice(before).find(e=>e.kind==='speed');
    if(speedEvent)this.emit(uid,'speed','Above the configured speed threshold',speedEvent.t,{drive:l.drive});
    if(l.drive&&l.screen!==null)l.drive.screenObserved=true;
    l.last=p;l.stale=false;
    this.db.prepare('INSERT OR REPLACE INTO points VALUES (?,?,?,?,?,?,?)').run(uid,p.t,p.lat,p.lon,p.acc,p.s,p.place);
    this.persist(uid);
    return true;
  }
  state(s){
    if(!s||['unknown','unavailable'].includes(s.state))return;
    const t=Math.floor(Date.parse(s.last_updated)/1000);
    if(!Number.isFinite(t))return;
    const a=s.attributes||{};
    for(const [uid,m] of Object.entries(this.cfg.people)){
      if(!this.sharing(uid))continue;
      const l=this.live[uid];
      if(s.entity_id===m.tracker){
        this.accept(uid,fix(a,t));
        if(!m.battery&&(a.battery_level??a.battery)!=null)this.battery(uid,Number(a.battery_level??a.battery),t);
      }
      if(s.entity_id===m.battery)this.battery(uid,Number(s.state),t);
      if(s.entity_id===m.screen&&t>=l.since){
        if(l.screen==='off'&&s.state==='on'&&l.drive&&t>=l.drive.start&&Math.abs(l.drive.end-t)<=12)
          l.drive.events.push({kind:'screen',t,value:1});
        l.screen=s.state;
        if(l.drive)l.drive.screenObserved=true;
        this.persist(uid);
      }
    }
  }
  battery(uid,v,t){
    const l=this.live[uid];if(!Number.isFinite(v)||v<0||v>100||t<l.since||t<(l.battery?.t||0))return;
    if(v<10&&(l.battery?.v??100)>=10&&now()-t<120){
      this.automation(uid,'battery_low',{percent:v});this.notify(uid,'battery_low',t);
    }
    l.battery={v,t};
    if(v<=15&&!l.low){this.emit(uid,'battery','Battery at '+v+'%',t); l.low=true}
    if(v>20)l.low=false;
    this.persist(uid);
  }
  tick(t=now()){
    for(const u of this.members()){
      const l=this.live[u.id];if(!l)continue;
      let changed=false;
      if(l.due&&t>=l.due){l.due=0;changed=true;this.emit(u.id,'timer','Check-in overdue',t)}
      if(l.until&&t>=l.until){l.since=t;l.until=0;changed=true}
      if(l.since){
        if(l.drive&&(t-l.last.t>gap||(l.drive.stopping&&t-l.drive.end>=parked))){
          this.finish(u.id,l.drive);l.drive=null;changed=true;
        }
        if(!l.stale&&t-(l.last?.t||l.since)>this.cfg.stale*60){
          this.emit(u.id,'stale','No fresh location update',t);l.stale=true;changed=true;
        }
      }
      if(changed)this.persist(u.id);
    }
  }
  prune(t=now()){
    const cut=t-this.cfg.days*86400;
    this.db.prepare('DELETE FROM alert_links WHERE t<? OR trip_start<?').run(cut,cut);
    for(const table of ['points','trips','feed'])this.db.prepare('DELETE FROM '+table+' WHERE t<?').run(cut);
    for(const [id,l] of Object.entries(this.live)){
      if(l.last?.t<cut){l.last=null;l.drive=null;l.inside=null}
      if(l.battery?.t<cut)l.battery=null;
      if(l.drive?.start<cut)l.drive=null;
      this.persist(id);
    }
  }

  report(uid,from,to){
    check(this.access(uid),'Member unavailable',404);
    check(Number.isFinite(from)&&Number.isFinite(to)&&to>from&&to-from<=367*86400);
    return this.db.prepare('SELECT v FROM trips WHERE uid=? AND t>=? AND t<? ORDER BY t DESC')
      .all(uid,from,to).map(r=>JSON.parse(r.v));
  }
  route(uid,from,to){
    check(this.access(uid),'Member unavailable',404);
    check(Number.isFinite(from)&&Number.isFinite(to)&&to>=from&&to-from<=367*86400);
    return this.db.prepare('SELECT t,lat,lon,acc,s,place FROM points WHERE uid=? AND t BETWEEN ? AND ? ORDER BY t LIMIT 86401')
      .all(uid,from,to);
  }
  snapshot(uid){
    const {people,...settings}=this.cfg;
    const me=this.user(uid);
    return {me,settings,eventAlias:people[uid]?.alias,events:!!people[uid]?.events,zones:this.zones,phone:people[uid]?.tracker,notify:people[uid]?.notify,
      canPush:!!people[uid]?.notify,push:!!people[uid]?.push,alerts:choices(this,uid),
      members:this.members().map(u=>{
        const l=this.live[u.id]||empty(),m=people[u.id];
        return {...u,linked:!!m?.tracker,screen:!!m?.screen,sharing:!!l.since,until:l.until,
          last:l.last,battery:l.battery,stale:l.stale,due:l.due,driving:!!l.drive?.valid};
      }),
      feed:this.db.prepare('SELECT * FROM feed ORDER BY t DESC,rowid DESC LIMIT 120').all()
        .filter(f=>this.access(f.uid)),
      setup:me.admin?{people:Object.fromEntries(Object.entries(people).map(([id,{alerts,...rest}])=>[id,rest])),
        users:this.users,...this.catalog}:undefined};
  }
  action(uid,b){
    check(this.access(uid),'Access denied',403);
    const m=this.cfg.people[uid],admin=this.user(uid).admin;
    const l=this.live[uid]??=empty();
    const t=now();
    switch(b.type){
      case 'openAlert':return this.openAlert(uid,b.id);
      case 'configure':
        check(admin,'Administrator required',403);this.configure(b.settings);break;
      case 'sharing':
        check(m?.tracker,'An administrator needs to link your phone first.');
        if(b.on===true){
          if(!l.since){l.since=t;l.until=0;this.persist(uid)}
        }else this.pause(uid,b.hour?t+3600:0);
        break;
      case 'events':
        check(m?.tracker&&m.alias&&typeof b.on==='boolean','Ask an administrator to assign an automation alias and tracker.');
        m.events=b.on;this.put('family',this.cfg);break;
      case 'notifications':{
        check(m?.notify&&b.target===m.notify,'Your linked phone changed. Reopen Settings and check the target.',409);
        check(typeof b.on==='boolean'&&b.alerts&&validAlerts(b.alerts),'Invalid notification choices.');
        const ids=Object.keys(b.alerts.members),zones=new Set(this.zones.map(z=>z.id));
        check(ids.length===this.members().length&&ids.every(id=>this.access(id))&&
          Object.values(b.alerts.members).every(r=>[...r.arrived,...r.departed].every(z=>zones.has(z))),
          'Members or places changed. Reopen Settings and review your choices.',409);
        const next={...this.cfg,people:{...this.cfg.people,[uid]:{...m,push:b.on,alerts:b.alerts}}};
        this.put('family',next);this.cfg=next;break;
      }
      case 'push':
        check(m?.notify,'Link a notification target first.');
        m.push=!!b.on;this.put('family',this.cfg);break;
      case 'locate':
        check(m?.notify&&m.push&&this.sharing(uid)&&this.catalog.mobile.includes(m.notify),
          'Enable sharing and phone alerts on your linked device first.');
        this.send(m.notify,'locate');break;
      case 'fix':
        check(this.sharing(uid),'Sharing is paused.',403);
        check(this.accept(uid,fix(b.point,t)),'Waiting for a usable GPS fix.',422);return {ok:true};
      case 'role':{
        check(['driver','passenger','unknown'].includes(b.role));
        const d=this.report(uid,b.t,b.t+1)[0];check(d,'Trip unavailable',404);
        d.role=b.role;
        this.db.prepare('UPDATE trips SET v=? WHERE uid=? AND t=?').run(JSON.stringify(d),uid,d.start);
        break;
      }
      case 'timer':
        check([0,15,30,60,120,240].includes(b.minutes));
        l.due=b.minutes?t+b.minutes*60:0;this.persist(uid);
        this.emit(uid,'check',b.minutes?'Check-in expected within '+b.minutes+' minutes':'Timer cancelled',t,{check:b.minutes?'set':'cancel'});break;
      case 'check':
        l.due=0;this.persist(uid);this.emit(uid,'check','Checked in • I’m safe');break;
      case 'help':this.emit(uid,'help','Needs help • Please contact me now');break;
      case 'message':
        check(typeof b.text==='string'&&b.text.trim()&&b.text.length<=400);
        this.emit(uid,'message',b.text.trim());break;
      case 'erase':
        check(b.uid===uid||admin,'Access denied',403);check(!!this.user(b.uid));
        this.erase(b.uid);break;
      case 'compare':{
        check(Array.isArray(b.rows)&&b.rows.length>=1&&b.rows.length<=7);
        const people=b.uid?[b.uid]:this.members().map(u=>u.id);
        let end=Infinity;
        return b.rows.map(({from,to})=>{
          check(to<=end&&to>from&&to-from<=32*86400);
          end=from;
          return KinwayMetrics.summarize(people.flatMap(id=>this.report(id,from,to)));
        });
      }
      case 'report':return this.members().map(u=>({uid:u.id,trips:this.report(u.id,b.from,b.to)}));
      case 'route':return this.route(b.uid,b.from,b.to);
      default:check(false);
    }
    return this.snapshot(uid);
  }
}
