'use strict';
const PhoneAlerts=(()=>{
 const groups=[
   ['Driving',[['start','Drive started'],['trip','Drive finished'],['speed','High speed'],['braking','Hard braking'],['acceleration','Rapid acceleration']]],
   ['Family activity',[['help','Help requests'],['timer','Overdue check-ins'],['check','Check-ins & timer changes'],['message','New messages'],['stale','Stale location']]]
 ];
 const none=()=>({topics:[],arrived:[],departed:[]});
 function memberRow(u){
   const r=data.alerts?.members[u.id]||none();
   const box=(type,value,on,label)=>`<label class="check"><input type="checkbox" data-choice="${type}" value="${esc(value)}" ${on?'checked':''}>${esc(label)}</label>`;
   return `<details class="alertMember" data-member="${u.id}">
    <summary>${esc(u.name)}${u.id===data.me.id?' (you)':''} <span class="chip gray"></span></summary>
    <div class="actions"><button type="button" data-select="all">Select all</button><button type="button" data-select="none">Clear all</button></div>
    <h3>Places</h3>
    ${data.zones.map(z=>`<div class="alertZone"><b>${esc(z.name)}</b>
      ${box('arrived',z.id,r.arrived.includes(z.id),'Arrives')}${box('departed',z.id,r.departed.includes(z.id),'Leaves')}</div>`).join('')||'<small>Ask an administrator to select zones in Places & reports.</small>'}
    ${groups.map(([name,items])=>`<h3>${name}</h3><div class="alertChoices">${items.map(([key,label])=>box('topics',key,r.topics.includes(key),label)).join('')}</div>`).join('')}
    <label class="space">Low battery<select class="alertBattery">
     ${option('','Off','')}${option('battery','15% or lower',r.topics.includes('battery')?'battery':'')}
     ${option('battery_low','Below 10%',r.topics.includes('battery_low')?'battery_low':'')}</select></label>
    </details>`;
 }
 function panel(){
   const detail=data.alerts?.detail||'private';
   return `<section id="phoneAlerts" class="panel">
    <div class="line"><h2>My notifications</h2><span id="alertState">${chip(data.push?'On':'Off',data.push?'':'gray')}</span></div>
    ${!data.canPush?`<p>${data.setup?'In Access & phones, choose your own phone under “Notify this person’s phone” and save family settings.':'Ask an administrator to link your notification target in Access & phones.'}</p>`:`
    <p>Choose which updates reach your phone. No automation or event alias is required.</p>
    <div class="line space"><label class="check"><input type="checkbox" id="receiveAlerts" ${data.push?'checked':''}>Enable phone alerts</label>
    <button type="button" id="tryPhone">Send test</button></div>
    <small>To ${esc(data.notify)}</small>
    <label class="space">Show in notifications<select id="alertDetail">
     ${option('private','Private · generic alerts',detail)}
     ${option('activity','Activity only',detail)}
     ${option('full','Names, places & trip summaries',detail)}</select></label>
    <p id="detailHint" class="tiny"></p>
    <p class="tiny">Push notifications may pass through Apple or Google and appear on a locked phone. Coordinates and message contents are always excluded.</p>
    <h3>Choose by member</h3>
    <small>Open a name to choose alerts. Unchecked items stay muted, including help requests.</small>
    ${[...data.members].sort((a,b)=>Number(a.id===data.me.id)-Number(b.id===data.me.id)).map(memberRow).join('')}
    <div class="actions space"><button type="button" id="saveAlerts" class="primary">Save notifications</button><small id="alertTotal"></small></div>
    <p role="status" id="alertResult"></p>
    <p class="tiny">These choices affect your linked phone only. The family feed stays active. Existing automations may send duplicate alerts.</p>`}
    </section>`;
 }
 function init(){
   const host=root.querySelector('#phoneAlerts');if(!host||!data.canPush)return;
   const get=id=>host.querySelector('#'+id);
   const memberRows=[...host.querySelectorAll('.alertMember')],master=get('receiveAlerts'),detail=get('alertDetail');
   const target=data.notify,result=get('alertResult');
   let busy=false;
   function collect(){
     const members={};let total=0;
     for(const row of memberRows){
       const rule=none();
       for(const item of row.querySelectorAll('[data-choice]:checked'))rule[item.dataset.choice].push(item.value);
       const battery=row.querySelector('select').value;
       if(battery)rule.topics.push(battery);
       const n=rule.topics.length+rule.arrived.length+rule.departed.length;
       total+=n;
       const badge=row.querySelector('summary .chip');
       badge.textContent=n?n+' selected':'Muted';badge.className=n?'chip':'chip gray';
       members[row.dataset.member]=rule;
     }
     get('alertTotal').textContent=total+' selected'+(master.checked?'':' · paused');
     get('detailHint').textContent={
       private:'Example · New family update. Open Kinway. Help and overdue alerts identify the type of request.',
       activity:'Example · Arrival at a saved place. Names and place names stay hidden.',
       full:'Example · Alex arrived at School. Drive alerts can include distance, duration, peak speed and score.'
     }[detail.value];
     return {detail:detail.value,members};
   }
   function changed(){collect();result.textContent='Unsaved changes. Select Save notifications.'}
   host.onchange=changed;
   host.onclick=e=>{
     const action=e.target.dataset.select;if(!action)return;
     const row=e.target.closest('details');
     for(const el of row.querySelectorAll('[data-choice]'))el.checked=action==='all';
     const battery=row.querySelector('select');battery.value=action==='all'?battery.value||'battery':'';
     changed();
   };
   async function run(fn){
     if(busy)return;
     const lock=on=>host.querySelectorAll('input,select,button').forEach(el=>el.disabled=on);
     busy=true;lock(true);
     try{await fn()}catch(e){result.textContent=e.message}finally{busy=false;lock(false)}
   }
   get('tryPhone').onclick=()=>run(async()=>{
     if(demo){result.textContent='Preview only. No notification sent.';return}
     result.textContent='Sending a test…';await api({type:'testPhone',target});
     result.textContent='Home Assistant accepted the test. Check your phone. This does not save changes.';
   });
   get('saveAlerts').onclick=()=>run(async()=>{
     const alerts=collect();
     if(master.checked&&alerts.detail==='full'&&(!data.push||data.alerts?.detail!=='full')&&
       !confirm('Include names, place names and driving details in push notifications? These may be visible on the lock screen and pass through Apple or Google.'))return;
     const on=master.checked;
     result.textContent='Saving…';
     const next=await api({type:'notifications',alerts,on,target});
     if(!host.isConnected)return;
     data=next;
     get('alertState').innerHTML=chip(on?'On':'Off',on?'':'gray');
     const any=Object.values(alerts.members).some(r=>r.topics.length+r.arrived.length+r.departed.length>0);
     result.textContent=!on?'Notifications paused. Your selections are saved.':any?
       'Notifications saved. Only selected updates will be sent.':'Notifications saved. All members are muted. Open a name and select alerts to receive updates.';
     const locate=root.querySelector('#locatePhone');
     if(locate)locate.hidden=!on;
   });
   collect();
 }
 return {panel,init};
})();
