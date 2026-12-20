import {parentPort,workerData} from 'node:worker_threads';
import {statfsSync,openSync,writeSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {regions} from './regions.mjs';
import {compileCanada,regional} from './canada.mjs';
import {offline} from './http.mjs';

export const reserve=512*1024*1024;
export const free=folder=>{const s=statfsSync(folder);return s.bavail*s.bsize};
export const space=(size,ca)=>Math.ceil(size*(ca?6:1.03))+reserve;
export function allowed(url){
 const u=new URL(url);
 if(u.origin!=='https://download.geofabrik.de'||u.username||u.password||
    u.search||u.hash||!/^\/[a-z0-9._/-]+\.(osm\.pbf|mbtiles)$/i.test(u.pathname))
  throw Error('Map source blocked');
 return u.href;
}
export async function remote(region,method,signal,request=fetch){
 let url=region.url;
 for(let i=0;i<5;i++){
  const r=await request(allowed(url),{method,redirect:'manual',signal,
    headers:{'User-Agent':'Kinway/0.3 offline region installer','Accept-Encoding':'identity'}});
  if(r.status===200)return r;
  await r.body?.cancel();
  if(![301,302,303,307,308].includes(r.status)||!r.headers.get('location'))throw Error('Region unavailable');
  url=new URL(r.headers.get('location'),url).href;
 }
 throw Error('Redirect limit');
}
async function install({folder,id}){
 const region=regions.find(r=>r.id===id),ca=id.startsWith('ca-');
 const part=join(folder,'.incoming'),input=ca?join(folder,'.source'):part;
 const control=new AbortController();
 let timeout,phase='download',reason='';
 const heartbeat=()=>{clearTimeout(timeout);timeout=setTimeout(()=>control.abort(),90000)};
 const send=p=>parentPort.postMessage(p);
 function requireSpace(min){
  if(free(folder)<min){reason='Insufficient disk space. Free some storage and retry.';throw Error(reason)}
 }
 try{
  heartbeat();
  const r=await remote(region,'GET',control.signal);
  const size=Number(r.headers.get('content-length'));
  if(!Number.isSafeInteger(size)||size<=0)throw Error('Missing size');
  requireSpace(space(size,ca));
  let n=0,last=0;
  const fd=openSync(input,'wx',0o600);
  try{
    for await(const chunk of r.body){
      heartbeat();
      if(n+chunk.length>size)throw Error('Oversized map');
      for(let i=0;i<chunk.length;){
        const wrote=writeSync(fd,chunk,i,chunk.length-i);if(!wrote)throw Error('Disk write failed');i+=wrote;
      }
      n+=chunk.length;
      if(Date.now()-last>350||n===size){
        requireSpace(reserve);send({phase,done:n,total:size});last=Date.now();
      }
    }
  }finally{closeSync(fd);clearTimeout(timeout)}
  if(n!==size)throw Error('Short download');
  if(ca){
    phase='build';last=0;
    compileCanada(input,join(folder,'.nodes'),part,(done,total,roads)=>{
      if(Date.now()-last<350&&done!==total)return;
      last=Date.now();requireSpace(reserve);send({phase,done,total,roads});
    });
  }
  phase='verify';send({phase,done:size,total:size});
  const m=ca?regional(part):offline(part);
  if(!m?.vector||m.max!==14)throw Error('Invalid map');
  try{
    if(!ca){
      const {DatabaseSync}=await import('node:sqlite');
      const check=new DatabaseSync(part,{readOnly:true});
      try{
       check.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
       const t=check.prepare('SELECT tile_column x,tile_row y FROM tiles WHERE zoom_level=14 LIMIT 1').get();
       if(!t||!m.image(14,t.x,16383-t.y)?.length)throw Error('Missing tiles');
      }finally{check.close()}
    }
  }finally{m.close()}
  send({phase:'ready',done:size,total:size});
 }catch{
  send({phase:'error',message:reason||(phase==='download'?'Download failed. Check internet access, storage and region availability.':'Map preparation failed. Check storage and retry with a fresh download.')});
 }finally{clearTimeout(timeout);control.abort()}
}
if(parentPort&&workerData?.kind==='install-region')await install(workerData);
