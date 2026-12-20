import {Worker} from 'node:worker_threads';
import {mkdirSync,statSync,renameSync,unlinkSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {regions} from './regions.mjs';
import {check} from './family.mjs';
import {atlas} from './http.mjs';
import {free,remote,space} from './fetch-map.mjs';
const source=id=>regions.find(r=>r.id===id);
function erase(path){try{unlinkSync(path)}catch(e){if(e.code!=='ENOENT')throw e}}
export class MapManager{
 constructor(folder,legacy){
   this.folder=folder;this.legacy=legacy;
   mkdirSync(folder,{recursive:true,mode:0o700});
   this.cleanup();this.reload();
 }
 file(id){return join(this.folder,id+(id.startsWith('ca-')?'.kwmap':'.mbtiles'))}
 cleanup(){
   for(const name of ['.incoming','.source','.nodes','.incoming-journal','.nodes-journal'])erase(join(this.folder,name));
 }
 reload(){
   this.current=atlas(this.legacy,this.folder);
   this.version=Date.now();
   this.installed=[];
   for(const f of readdirSync(this.folder)){
     const id=f.replace(/\.(kwmap|mbtiles)$/,'');
     const r=source(id);
     if(!r||this.file(id)!==join(this.folder,f))continue;
     const meta=statSync(this.file(id));
     this.installed.push({id,name:r.name,group:r.group,size:meta.size,date:meta.mtimeMs});
   }
 }
 status(){
   return {job:this.job||null,busy:!!this.worker,installed:this.installed,free:free(this.folder),
     version:this.version,legacy:Math.max(0,(this.current?.count||0)-this.installed.length)};
 }
 async action(admin,{op,id}){
   check(admin,'Administrator required',403);
   if(op==='list')return {...this.status(),regions:regions.map(({id,name,group})=>({id,name,group}))};
   if(op==='status')return this.status();
   const region=source(id);check(region,'Choose a valid region');
   if(op==='cancel'){
     check(this.worker&&this.job.id===id,'No matching job',409);
     this.cancel=true;this.job.phase='cancelling';void this.worker.terminate();
     return this.status();
   }
   check(!this.worker,'Another map is being prepared',409);
   if(op==='size'){
     try{
       const r=await remote(region,'HEAD',AbortSignal.timeout(12000));
       const size=Number(r.headers.get('content-length'));
       if(!(size>0))throw Error();
       return {size,required:space(size,id.startsWith('ca-')),free:free(this.folder)};
     }catch{check(false,'Could not check the map size. Try again later.',502)}
   }
   if(op==='remove'){
     check(this.installed.some(f=>f.id===id),'Not installed',404);
     this.current?.close();
     try{erase(this.file(id))}finally{this.reload()}
     this.job=null;return this.status();
   }
   check(op==='start','Invalid map action');
   this.cleanup();
   this.cancel=false;
   const w=this.worker=new Worker(new URL('./fetch-map.mjs',import.meta.url),{
     workerData:{folder:this.folder,id,kind:'install-region'},env:{},execArgv:[]});
   this.job={id,phase:'connecting',done:0,total:0};
   w.on('message',info=>{if(!this.cancel)this.job={id,...info}});
   w.on('error',()=>{this.job={id,phase:'error',message:'The map worker stopped unexpectedly.'}});
   w.on('exit',code=>{
     try{
       if(this.cancel)this.job={id,phase:'cancelled'};
       else if(!code&&this.job.phase==='ready'){
         // Same-directory rename replaces the old version only after validation.
         this.current?.close();
         try{renameSync(join(this.folder,'.incoming'),this.file(id))}finally{this.reload()}
         this.job.phase='installed';
       }else if(this.job.phase!=='error')this.job={id,phase:'error',message:'Download interrupted. Retry when ready.'};
       this.cleanup();
     }catch{this.job={id,phase:'error',message:'Could not activate the map. Check disk space and restart Kinway.'}}
     this.worker=null;
   });
   return this.status();
 }
 async close(){
   if(this.worker){this.cancel=true;await this.worker.terminate()}
   this.current?.close();
 }
}
