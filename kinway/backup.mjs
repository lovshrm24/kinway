import {backup,DatabaseSync} from 'node:sqlite';
import {createReadStream,createWriteStream,openSync,readSync,closeSync,appendFileSync,
  statSync,mkdirSync,rmSync,mkdtempSync,readdirSync,statfsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createCipheriv,createDecipheriv,randomBytes,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {createGzip,createGunzip} from 'node:zlib';
import {Family,check,now,validProfile} from './family.mjs';
import {regions} from './regions.mjs';

// Only logical records cross the trust boundary. No uploaded SQL, paths or SQLite files.
const schema={settings:'k,v',points:'uid,t,lat,lon,acc,s,place',trips:'uid,t,v',feed:'uid,t,kind,body'};
const tables=Object.keys(schema);
const magic=Buffer.from('KINWAY01'), chunk=384*1024, maxFile=512*1024**2;
const passKey=(password,salt)=>promisify(scrypt)(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024**2});
const isId=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const valid=x=>check(x,'Invalid or unsupported Kinway backup.');
const isTime=x=>Number.isSafeInteger(x)&&x>=0&&x<1e11;
const string=x=>typeof x==='string';
function checkTrip(d,t){
  valid(d&&isTime(d.start)&&d.start===t&&isTime(d.end)&&d.end>=t&&
    ['unknown','driver','passenger'].includes(d.role)&&string(d.from)&&string(d.to)&&
    [d.metres,d.peak,d.paired,d.limit,d.segments,d.sparse].every(Number.isFinite)&&
    validProfile({brake:d.brake,accel:d.accel})&&
    (d.pairedSeconds==null||Number.isFinite(d.pairedSeconds)&&d.pairedSeconds>=0)&&
    Array.isArray(d.events)&&d.events.every(e=>isTime(e.t)&&Number.isFinite(e.value)&&
      ['speed','braking','acceleration','screen'].includes(e.kind)));
}
function validate(table,row){
  valid(Array.isArray(row)&&row.length===schema[table].split(',').length);
  const [id,t,a,b,c,d,e]=row;
  if(table==='settings'){
    valid(string(t));
    const v=JSON.parse(t);
    if(id==='family'){
      valid(Number.isInteger(v.days)&&v.days>=1&&v.days<=365&&Number.isFinite(v.limit)&&
        v.limit>=20&&v.limit<=250&&Number.isInteger(v.stale)&&v.stale>=5&&v.stale<=1440&&
        ['km','mi'].includes(v.units)&&Array.isArray(v.zones)&&v.zones.every(string)&&
        v.people&&typeof v.people==='object'&&!Array.isArray(v.people));
      for(const [uid,p] of Object.entries(v.people)){
        valid(isId(uid)&&validProfile(p)&&typeof p.allow==='boolean'&&typeof p.push==='boolean'&&
          [p.tracker,p.battery,p.screen,p.notify].every(string)&&
          (!p.notify||/^mobile_app_[a-z0-9_]+$/.test(p.notify)));
      }
    }else{
      valid(isId(id)&&isTime(v.since)&&isTime(v.until)&&isTime(v.due)&&
        (!v.inside||Array.isArray(v.inside)&&v.inside.every(string)));
      if(v.drive)checkTrip(v.drive,v.drive.start);
      if(v.last)valid(isTime(v.last.t)&&[v.last.lat,v.last.lon,v.last.acc].every(Number.isFinite));
    }
    return;
  }
  valid(isId(id)&&isTime(t));
  if(table==='points')valid([a,b,c].every(Number.isFinite)&&Math.abs(a)<=90&&Math.abs(b)<=180&&
    c>0&&(d===null||Number.isFinite(d))&&string(e));
  if(table==='trips'){valid(string(a));checkTrip(JSON.parse(a),t)}
  if(table==='feed')valid(string(a)&&string(b));
}
function readAt(path,offset,length){
  const file=openSync(path,'r'),bytes=Buffer.alloc(length);
  try{valid(readSync(file,bytes,0,length,offset)===length);return bytes}
  finally{closeSync(file)}
}
function counts(db){
  return Object.fromEntries(tables.map(t=>[t,db.prepare('SELECT count(*) AS n FROM '+t).get().n]));
}
function* records(db,meta){
  let lines=JSON.stringify(meta)+'\n';
  for(const t of tables){
    const query=db.prepare('SELECT '+schema[t]+' FROM '+t+' ORDER BY rowid');
    for(const row of query.iterate()){
      lines+=JSON.stringify([t,Object.values(row)])+'\n';
      if(lines.length>65536){yield Buffer.from(lines);lines=''}
    }
  }
  if(lines)yield Buffer.from(lines);
}
async function save(family,maps,uid,folder,password){
  const snapshot=join(folder,'snapshot'),out=join(folder,'archive');
  const salt=randomBytes(16),iv=randomBytes(12),header=Buffer.concat([magic,salt,iv]);
  const cipher=createCipheriv('aes-256-gcm',await passKey(password,salt),iv);
  cipher.setAAD(header);
  await backup(family.db,snapshot);
  const db=new DatabaseSync(snapshot,{readOnly:true});
  try{
    const meta={time:now(),admin:uid,counts:counts(db),regions:(maps?.installed||[]).map(r=>r.id)};
    appendFileSync(out,header,{mode:0o600});
    await pipeline(records(db,meta),createGzip(),cipher,createWriteStream(out,{flags:'a'}));
    appendFileSync(out,cipher.getAuthTag());
    const size=statSync(out).size;
    check(size<=maxFile,'Backup exceeds the 512 MiB transfer limit. Keep a full Home Assistant backup.',413);
    return {...meta,size};
  }finally{db.close();rmSync(snapshot,{force:true})}
}
async function unlock(folder,password){
  const path=join(folder,'archive'),size=statSync(path).size;
  valid(size>52);
  const head=readAt(path,0,36);
  valid(head.subarray(0,8).equals(magic));
  const key=await passKey(password,head.subarray(8,24));
  const decipher=createDecipheriv('aes-256-gcm',key,head.subarray(24));
  decipher.setAAD(head);
  decipher.setAuthTag(readAt(path,size-16,16));
  // Authenticate the entire archive before attempting decompression or parsing.
  try{
    await pipeline(createReadStream(path,{start:36,end:size-17}),decipher,
      createWriteStream(join(folder,'verified'),{flags:'wx',mode:0o600}));
  }catch(e){
    if(e.code==='ENOSPC')throw e;
    check(false,'Incorrect password or damaged backup. Nothing was restored.');
  }
}
async function stage(folder,family){
  const target=new Family(join(folder,'incoming'));
  const db=target.db,statements=new Map();
  let meta,bytes=0;
  try{
    db.exec('BEGIN');
    for(const name of tables){
      const slots=schema[name].split(',').map(()=>'?').join(',');
      statements.set(name,db.prepare('INSERT INTO '+name+' VALUES ('+slots+')'));
    }
    await pipeline(createReadStream(join(folder,'verified')),createGunzip(),async stream=>{
      let rest='';
      stream.setEncoding('utf8');
      for await(const part of stream){
        bytes+=Buffer.byteLength(part);
        check(bytes<=4*1024**3,'Expanded backup exceeds 4 GiB.',413);
        const lines=(rest+part).split('\n');rest=lines.pop();
        valid(rest.length<16*1024**2);
        for(const line of lines){
          const item=JSON.parse(line);
          if(!meta){
            valid(item&&isTime(item.time)&&isId(item.admin)&&item.counts&&
              Array.isArray(item.regions)&&item.regions.every(string));
            check(family.user(item.admin)?.admin,'Use a backup from this Home Assistant household with its original administrator.',409);
            meta=item;continue;
          }
          const [name,row]=item;
          valid(statements.has(name));
          validate(name,row);
          statements.get(name).run(...row);
        }
      }
      valid(!rest&&meta);
    });
    const totals=counts(db);
    valid(tables.every(t=>totals[t]===meta.counts[t]));
    db.exec('COMMIT');
    target.reload();
    const people=Object.keys(target.cfg.people);
    const missing=people.filter(id=>!family.user(id)).length;
    const members=family.users.filter(u=>u.admin||target.cfg.people[u.id]?.allow).map(u=>u.name);
    const maps=regions.filter(r=>meta.regions.includes(r.id)).map(r=>r.name);
    // Never restart an old location consent or an expired check-in on import.
    // Close qualifying drives without firing historical notifications.
    let finished=0;
    for(const id of people){
      const l=target.live[id];
      if(target.cfg.people[id].events)target.cfg.people[id].events=false;
      if(l.drive?.valid){
        db.prepare('INSERT OR IGNORE INTO trips VALUES (?,?,?)').run(id,l.drive.start,JSON.stringify(l.drive));
        finished++;
      }
      l.drive=null;l.since=0;l.until=0;l.due=0;l.inside=null;l.last=null;l.stale=false;
      target.persist(id);
    }
    if(target.read('family'))target.put('family',target.cfg);
    return {time:meta.time,counts:totals,days:target.cfg.days,maps,missing,members,finished};
  }finally{db.close()}
}
function replace(family,folder){
  const db=family.db;
  db.prepare('ATTACH DATABASE ? AS incoming').run(join(folder,'incoming'));
  try{
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec('DELETE FROM main.alert_links');
      for(const t of tables)db.exec('DELETE FROM main.'+t+'; INSERT INTO main.'+t+
        ' SELECT * FROM incoming.'+t+' ORDER BY rowid');
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
  }finally{db.exec('DETACH DATABASE incoming')}
  family.reload();
}
function populated(db){
  return !!db.prepare("SELECT 1 FROM settings WHERE k='family' UNION ALL SELECT 1 FROM points UNION ALL SELECT 1 FROM trips UNION ALL SELECT 1 FROM feed LIMIT 1").get();
}
const changes=db=>db.prepare('SELECT total_changes() AS n').get().n;
// One short-lived, administrator-bound transfer. Small requests work through HA ingress.
export function transfers(family,maps,base){
  if(base){
    mkdirSync(base,{recursive:true,mode:0o700});
    for(const name of readdirSync(base))if(/^kinway-[a-zA-Z0-9]{6}$/.test(name))
      rmSync(join(base,name),{recursive:true,force:true});
  }
  let active,busy=false,timer;
  function clear(){
    clearTimeout(timer);
    if(active)rmSync(active.folder,{recursive:true,force:true,maxRetries:3});
    active=undefined;
  }
  async function handle(uid,b,admin){
    admin();
    check(!busy,'Another transfer is processing. Please wait.',409);
    const start=['export','upload'].includes(b.op);
    if(start){
      check(!active||active.uid===uid,'Another administrator is transferring a backup.',409);
      clear();
      const folder=mkdtempSync(join(base||tmpdir(),'kinway-'));
      active={uid,folder,id:randomBytes(24).toString('hex'),mode:b.op,offset:0};
    }else check(active&&active.uid===uid&&active.id===b.id,'Transfer expired. Please start again.',409);
    clearTimeout(timer);
    busy=true;
    const s=active,file=join(s.folder,'archive');
    try{
      if(['export','preview'].includes(b.op))check(string(b.password)&&b.password.trim().length>=12&&
        b.password.length<=512,'Use a password of 12 to 512 characters.');
      if(b.op==='export'){
        const meta=await save(family,maps,uid,s.folder,b.password);
        admin();
        s.size=meta.size;
        return {id:s.id,size:s.size,counts:meta.counts,time:meta.time};
      }
      if(b.op==='upload'){
        check(Number.isInteger(b.size)&&b.size>52&&b.size<=maxFile,'Select a Kinway backup up to 512 MiB.');
        const {bavail,bsize}=statfsSync(s.folder);
        check(bavail*bsize>b.size*2+32*1024**2,'Free more space on the Home Assistant host first.',507);
        s.size=b.size;
        return {id:s.id,chunk};
      }
      if(b.op==='cancel'){clear();return {ok:true}}
      if(b.op==='write'){
        check(s.mode==='upload'&&s.offset===b.offset&&string(b.data));
        const data=Buffer.from(b.data,'base64');
        valid(data.length>0&&data.length===Math.min(chunk,s.size-s.offset));
        appendFileSync(file,data,{mode:0o600});s.offset+=data.length;
        return {offset:s.offset};
      }
      if(b.op==='preview'){
        check(s.mode==='upload'&&s.offset===s.size,'Incomplete upload.');
        await unlock(s.folder,b.password);
        const result=await stage(s.folder,family);
        rmSync(join(s.folder,'verified'));rmSync(file);
        admin();
        s.mode='preview';s.users=JSON.stringify(family.users);s.offset=0;
        s.changes=changes(family.db);
        if(populated(family.db)){
          const recovery=await save(family,maps,uid,s.folder,b.password);
          s.size=recovery.size;result.recovery={size:s.size,counts:recovery.counts};
        }else s.size=0;
        admin();
        return result;
      }
      if(b.op==='read'){
        check(s.mode!=='upload'&&s.offset===b.offset&&s.offset<s.size);
        const bytes=readAt(file,s.offset,Math.min(chunk,s.size-s.offset));s.offset+=bytes.length;
        if(s.offset===s.size&&s.mode==='export')clear();
        return {data:bytes.toString('base64')};
      }
      if(b.op==='restore'){
        check(s.mode==='preview'&&b.confirm==='RESTORE','Preview the backup and type RESTORE first.');
        check(s.offset===s.size&&(!s.size||b.saved===true),'Save the current installation backup first.');
        check(s.users===JSON.stringify(family.users)&&s.changes===changes(family.db),
          'Accounts or destination data changed. Pause sharing on the destination and preview again.',409);
        admin();
        replace(family,s.folder);
        clear();
        return {counts:counts(family.db)};
      }
      check(false);
    }catch(e){
      clear();
      if(e.status)throw e;
      if(e.code==='ENOSPC'||e.errcode===13)check(false,'Insufficient disk space. Free space and retry.',507);
      check(false,'Could not transfer this backup. Check the file and available space.',400);
    }finally{
      busy=false;
      if(active)timer=setTimeout(clear,15*60*1000).unref();
    }
  }
  return {handle,close(){if(!busy)clear()}};
}
