'use strict';
const KinwayBackup=(()=>{
 function panel(){
   return `<section id="backupPanel" class="panel">
    <div class="line"><h2>Backup &amp; restore</h2>${chip('Admin','gray')}</div>
    <p>Move settings, access, GPS history, driving reports and family activity between installations on this Home Assistant server.</p>
    <p class="tiny">Save changes first. Use a trusted browser and connection. Your password cannot be recovered. Download map files separately.</p>
    <div class="actions space">${btn('create','Create backup','subtle','download')}${btn('import','Restore backup')}</div>
    <div id="transfer"></div><p id="transferStatus" role="status" aria-live="polite"></p></section>`;
 }
 async function post(body){
   const r=await fetch('backup',{method:'POST',headers:{'Content-Type':'application/json','X-Kinway':'1'},
     body:JSON.stringify(body),redirect:'error',cache:'no-store'});
   if(!r.ok)throw Error((await r.text()).slice(0,200)||'Transfer failed. Reopen Kinway and retry.');
   return r.json();
 }
 const count=(n,one,many)=>n.toLocaleString()+' '+(n===1?one:many);
 const summary=c=>[count(c.trips,'trip','trips'),count(c.points,'GPS point','GPS points'),count(c.feed,'activity entry','activity entries')].join(' · ');
 function init(){
   const panel=root.querySelector('#backupPanel');if(!panel)return;
   const box=panel.querySelector('#transfer'),status=panel.querySelector('#transferStatus');
   const val=id=>box.querySelector('#'+id)?.value;
   let id,working=false;
   const note=text=>{status.textContent=text};
   function progress(label,n,size){note(label+' · '+Math.floor(n/size*100)+'%')}
   async function download(size,prefix){
     const blobs=[];
     for(let offset=0;offset<size;){
       const {data}=await post({op:'read',id,offset});
       const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
       blobs.push(new Blob([bytes]));offset+=bytes.length;
       progress('Downloading',offset,size);
     }
     const a=document.createElement('a');
     a.href=URL.createObjectURL(new Blob(blobs,{type:'application/octet-stream'}));
     a.download=prefix+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.kinway';
     document.body.appendChild(a);a.click();a.remove();
     setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   }
   async function upload(file){
     const s=await post({op:'upload',size:file.size});id=s.id;
     let offset=0;
     while(offset<file.size){
       const bytes=new Uint8Array(await file.slice(offset,offset+s.chunk).arrayBuffer());
       let binary='';
       for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
       ({offset}=await post({op:'write',id,offset,data:btoa(binary)}));
       progress('Uploading to this Kinway installation',offset,file.size);
     }
   }
   function preview(v){
     box.innerHTML=`<div class="stack space"><div><b>${esc(new Date(v.time*1000).toLocaleString())}</b>
       <p>${summary(v.counts)}</p><small>Retention of ${count(v.days,'day','days')}${v.finished?' · Closing '+count(v.finished,'active trip','active trips'):''}</small></div>
       <div><b>Members with access after restore</b><p>${esc(v.members.join(', '))}</p>
       ${v.missing?'<p class="notice">'+v.missing+' accounts missing from Home Assistant. Their history will remain unavailable.</p>':''}</div>
       <div><b>Offline maps to check</b><p>${esc(v.maps.join(', ')||'No downloaded regions listed')}</p>
       ${v.maps.length?'<small>Save this list. Download missing regions in Settings after restoring.</small>':''}</div>
       <div class="notice">This replaces all Kinway records in this installation. It can restore old access and deleted history. Sharing pauses for everyone, automation events turn off and check-in timers reset. Review permissions with your family before proceeding.</div>
       ${v.recovery?`<div><b>Current installation</b><p>${summary(v.recovery.counts)}</p>
       <p>Save a recovery copy with the same password before replacing these records. New activity here will invalidate this preview.</p>
       <div class="actions space">${btn('recovery','Download recovery copy','','download')}</div></div>`:''}
       <div id="confirmBox" ${v.recovery?'hidden':''}>
       ${v.recovery?'<label class="check"><input type="checkbox" id="saved"> I saved the recovery file</label>':''}
       <label>Type RESTORE to confirm<input id="confirmRestore" autocomplete="off" spellcheck="false"></label>
       <div class="actions space">${btn('commit','Replace and restore','danger')}</div></div>
       ${btn('cancel','Cancel restore','plain')}</div>`;
     if(v.recovery)box.querySelector('[data-act="recovery"]').dataset.size=v.recovery.size;
   }
   panel.onclick=async e=>{
     const target=e.target.closest('[data-act]');if(!target)return;
     e.stopPropagation();
     if(working)return;
     working=true;
     const action=target.dataset.act;
     const lock=v=>panel.querySelectorAll('button,input').forEach(el=>el.disabled=v);
     lock(true);note('');
     try{
       if(['create','import','cancel'].includes(action)){
         if(id)await post({op:'cancel',id}).catch(()=>{});
         id=null;box.innerHTML='';
         if(action==='cancel')return;
         const create=action==='create';
         box.innerHTML=`<div class="stack space">
          ${create?'':'<label>Kinway backup<input type="file" id="backupFile" accept=".kinway,application/octet-stream"></label>'}
          <label>${create?'New password · at least 12 characters':'Backup password'}<input type="password" maxlength="512" autocomplete="off" id="key"></label>
          ${create?'<label>Confirm password<input type="password" maxlength="512" autocomplete="off" id="repeatKey"></label>':''}
          <div class="actions">${create?btn('download','Download encrypted backup','primary','download'):btn('preview','Preview backup','primary')}${btn('cancel','Cancel','plain')}</div></div>`;
         return;
       }
       if(action==='download'||action==='preview'){
         const password=val('key');
         if(password.trim().length<12)return note('Use at least 12 characters.');
         if(action==='download'){
           if(password!==val('repeatKey'))return note('The passwords do not match.');
           note('Preparing encrypted backup…');
           const info=await post({op:'export',password});id=info.id;
           await download(info.size,'Kinway');
           id=null;box.innerHTML='';
           note(summary(info.counts)+'. Check your Downloads folder. Preview the saved file before switching installations.');
         }else{
           const file=box.querySelector('#backupFile').files[0];
           if(!file)return note('Choose a .kinway file first.');
           await upload(file);
           note('Verifying password and records…');
           preview(await post({op:'preview',id,password}));note('Preview only. No records changed. Expires after 15 minutes of inactivity.');
         }
       }else if(action==='recovery'){
         await download(+target.dataset.size,'Kinway-before-restore');
         target.remove();box.querySelector('#confirmBox').hidden=false;
         note('Verify the recovery file is saved before continuing.');
       }else if(action==='commit'){
         const confirm=val('confirmRestore'),saved=box.querySelector('#saved')?.checked??true;
         if(!saved||confirm!=='RESTORE')return note('Check the recovery file if requested and type RESTORE.');
         note('Restoring… Keep this page open.');
         const result=await post({op:'restore',id,confirm,saved});
         id=null;stopGPS();
         alert('Restored '+summary(result.counts)+'. Review settings and have each member start sharing again. Download any missing offline maps.');
         location.reload();
       }
     }catch(err){
       if(action==='commit')note('Reload and check your records before trying again. '+err.message);
       else note(err.message);
     }finally{working=false;lock(false)}
   };
 }
 return {init,panel};
})();
