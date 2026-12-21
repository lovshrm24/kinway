import {createServer} from 'node:http';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {check} from './family.mjs';
import {regional} from './canada.mjs';
import {transfers} from './backup.mjs';
export function offline(path){
  if(!existsSync(path))return null;
  let db;
  try{
    db=new DatabaseSync(path,{readOnly:true});
    db.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON');
    const tile=db.prepare('SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?');
    const meta=Object.fromEntries(db.prepare('SELECT name,value FROM metadata').all().map(m=>[m.name,m.value]));
    const vector=['pbf','mvt'].includes(meta.format);
    if(vector){
      const layers=JSON.parse(meta.json||'{}').vector_layers||[];
      if(!layers.some(l=>l.id==='streets')&&!/shortbread/i.test(meta.name||''))throw Error();
    }else if(!['jpg','jpeg','png','webp'].includes(meta.format))throw Error();
    const min=Number(meta.minzoom??0),max=Number(meta.maxzoom??(vector?14:19));
    if(!Number.isInteger(min)||!Number.isInteger(max)||min<0||max>24||min>max)throw Error();
    const [lon,lat]=String(meta.center||'').split(',').map(Number);
    const center=Math.abs(lat)<85&&Math.abs(lon)<=180?{lat,lon}:null;
    return {close:()=>db.close(),vector,min,max,center,
      attribution:vector?'© OpenStreetMap contributors · ODbL':(meta.attribution||'Local MBTiles').replace(/<[^>]+>/g,'').slice(0,250),
      image(z,x,y){
        if(z<min||z>max||x<0||y<0||x>=2**z||y>=2**z)return;
        const buf=tile.get(z,x,meta.scheme==='xyz'?y:2**z-y-1)?.tile_data;
        if(!buf||buf.length>8388608)return;
        if(vector&&buf[0]===31&&buf[1]===139)return gunzipSync(buf,{maxOutputLength:16777216});
        return buf;
      },type:vector?'application/octet-stream':'image/'+(meta.format==='jpg'?'jpeg':meta.format)};
  }catch{db?.close();console.warn('Skipped unreadable or unsupported MBTiles file.');return null}
}
export function atlas(folder,managed){
  const names=[];
  for(const dir of [managed,folder]){
    if(!dir||!existsSync(dir))continue;
    for(const d of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      if(d.isFile()&&(/\.mbtiles$/i.test(d.name)||(dir===managed&&/^ca-[a-z0-9-]+\.kwmap$/.test(d.name))))names.push(join(dir,d.name));
    }
  }
  const files=names.map(path=>{
    try{return path.endsWith('.kwmap')?regional(path):offline(path)}catch{return null}
  }).filter(Boolean);
  const base=files.find(f=>f.vector)||files[0];
  if(!base)return null;
  const usable=files.filter(f=>f.type===base.type&&f.max===base.max);
  return {...base,min:Math.min(...usable.map(f=>f.min)),count:usable.length,skipped:names.length-usable.length,
    close(){for(const f of files)f.close()},
    image(z,x,y){
      const parts=[];let total=0;
      for(const f of usable){
        const bytes=f.image(z,x,y);if(!bytes)continue;
        if(!base.vector)return bytes;
        total+=bytes.length;if(total>16777216)break;
        parts.push(bytes);
      }
      // A vector tile is a sequence of protobuf layers, including across region boundaries.
      return parts.length?Buffer.concat(parts):undefined;
    }};
}
export function identify(peer,headers,family){
  const uid=headers['x-remote-user-id'];
  check(peer==='172.30.32.2'&&typeof uid==='string'&&/^[a-f0-9]{32}$/.test(uid)&&family.access(uid),
    'Access denied. Ask a Home Assistant administrator to enable your account in Kinway.',403);
  return uid;
}
export function web(family,ha,fixedMap,manager,transferFolder){
  const backups=transfers(family,manager,transferFolder);
  const files=new Map([['/','index.html','text/html'],['/app.js','app.js','text/javascript'],
    ['/metrics.js','metrics.js','text/javascript'],['/reports.js','reports.js','text/javascript'],
    ['/notifications.js','notifications.js','text/javascript'],['/backup.js','backup.js','text/javascript'],['/streets.js','streets.js','text/javascript'],['/style.css','style.css','text/css']].map(([path,f,mime])=>[path,[readFileSync(new URL('public/'+f,import.meta.url)),mime]]));
  const recent=new Map();
  return createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    function reply(data,mime='application/json',status=200){
      res.writeHead(status,{'Content-Type':mime+(mime.startsWith('image/')||mime==='application/octet-stream'?'':'; charset=utf-8'),
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"});
      res.end(data);
    }
    try{
      check(ha.ready(),'Waiting for Home Assistant to verify users. Reload in a few seconds.',503);
      const auth=()=>identify(req.socket.remoteAddress,req.headers,family);
      const uid=auth(),path=req.url.split('?')[0];
      const map=manager?manager.current:fixedMap;
      const pack=v=>JSON.stringify(v?.me?{...v,appPath:ha.appPath?.()||null,mapVersion:manager?.version,tiles:map?.attribution||'',atlas:map?{
        vector:map.vector,min:map.min,max:map.max,center:map.center,count:map.count||1,skipped:map.skipped||0
      }:null,eventError:ha.eventWarning?.(),pushError:ha.warning()}:v);
      if(req.method==='GET'){
        if(files.has(path))return reply(...files.get(path));
        if(path==='/state')return reply(pack(family.snapshot(uid)));
        const match=path.match(/^\/tile\/(\d{1,2})\/(\d{1,8})\/(\d{1,8})$/);
        if(match&&map){
          const data=map.image(...match.slice(1).map(Number));
          if(data)return reply(data,map.type);
        }
        check(false,'Not found',404);
      }
      const admin=()=>check(ha.ready()&&auth()===uid&&family.user(uid)?.admin,'Administrator required',403);
      const transfer=path==='/backup';
      if(transfer)admin();
      check(req.method==='POST'&&(path==='/action'||transfer)&&req.headers['content-type']==='application/json'&&
        req.headers['x-kinway']==='1','Unsupported request',400);
      const chunks=[];let size=0;
      for await(const c of req){size+=c.length;check(size<=(transfer?540000:131072),'Request too large',413);chunks.push(c)}
      let b;
      try{b=JSON.parse(Buffer.concat(chunks))}catch{check(false)}
      if(transfer){
        check(b&&typeof b.op==='string');
        return reply(JSON.stringify(await backups.handle(uid,b,admin)));
      }
      check(b&&typeof b.type==='string'&&ha.ready()&&auth()===uid);
      if(b.type==='maps'&&manager)return reply(JSON.stringify(await manager.action(family.user(uid)?.admin,b)));
      if(['message','check','help','timer','locate','testEvent','testPhone'].includes(b.type)){
        const key=uid+b.type;
        check(Date.now()-(recent.get(key)||0)>(b.type==='locate'?60000:3000),'Please wait before trying again.',429);
        recent.set(key,Date.now());
      }
      if(b.type==='testPhone'){
        check(await ha.testPhone(uid,b.target),'Could not send. Check the linked Companion phone and try again.',409);
        return reply('{"ok":true}');
      }
      if(b.type==='testEvent'){
        check(await ha.testEvent(uid),'Test failed. Check sharing, event consent and the Home Assistant connection.',409);
        return reply('{"ok":true}');
      }
      reply(pack(family.action(uid,b)));
    }catch(err){
      if(!err.status)console.warn('Request could not be processed.');
      reply(err.status?err.message:'Request failed','text/plain',err.status||500);
    }
  }).on('close',backups.close);
}
