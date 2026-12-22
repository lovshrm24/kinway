'use strict';
const root=document.querySelector('#app'), demo=window.kinwayDemo;
let data,tab=demo?'Drives':'Map',selected='',filter='',period=7,trips=[],trip=null,route=[],day='',timer,watch=null,pointAt=0,revision=0;
const paths={
 Map:'M12 22C9 18 4 13 4 9a8 8 0 1 1 16 0c0 4-5 9-8 13Z M15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 Drives:'M3 16v-5l3-7h12l3 7v5H3Zm0-5h18M6 15h2m8 0h2M5 16v4m14-4v4',
 History:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2',
 Family:'M3 20v-2a6 6 0 0 1 12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0m3-3a4 4 0 0 1 0 7m1 2a5 5 0 0 1 4 5v2',
 Settings:'M4 6h10m5 0h1M4 12h2m5 0h9M4 18h8m5 0h3M19 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M11 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 check:'M4 12l5 5L20 6',help:'M12 7v6m0 3v1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 back:'M20 12H4m7-7-7 7 7 7',fit:'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M9 12h6m-3-3v6',
 next:'M9 5l7 7-7 7',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'};
const icon=k=>`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const logo='<svg width="32" height="36" viewBox="0 0 32 36" fill="none"><path fill="#bcf3ce" fill-rule="evenodd" d="M16 34C11 28 2 21 2 14a14 14 0 1 1 28 0c0 7-9 14-14 20ZM16 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z"/><circle cx="16" cy="14" r="4.2" fill="#ffb471"/></svg>';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const btn=(act,label,c='',key='')=>`<button type="button" class="${c}" data-act="${act}">${key?icon(key):''}${esc(label)}</button>`;
const chip=(s,c='')=>`<span class="chip ${c}">${esc(s)}</span>`;
const empty=s=>`<p class="empty">${esc(s)}</p>`;
const clock=t=>new Date(t*1000).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const date=t=>new Date(t*1000).toLocaleDateString([],{day:'numeric',month:'short'});
const stamp=t=>date(t)+' · '+clock(t);
const dur=s=>s<60?Math.round(s)+' sec':s<3600?Math.round(s/60)+' min':Math.floor(s/3600)+' h '+Math.floor(s/60%60)+' min';
const ago=t=>Date.now()/1000-t<60?'Just now':Date.now()/1000-t<86400?dur(Date.now()/1000-t)+' ago':stamp(t);
const unit=()=>data.settings.units, factor=()=>unit()==='km'?1:1.609344, speedUnit=()=>unit()==='km'?'km/h':'mph';
const speed=v=>Math.round(v*3.6/factor()),dist=m=>(m/1000/factor()).toFixed(1);
const member=id=>data.members.find(u=>u.id===id),self=()=>member(data.me.id);
const color=u=>['#146b56','#b35033','#5456ab','#247393','#956034','#8a4273'][Math.max(0,data.members.indexOf(u))%6];
const initials=u=>u.name.trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0)).join('').toUpperCase();
const avatar=u=>`<span class="avatar" style="--color:${color(u)}">${esc(initials(u))}</span>`;
const option=(v,s,current)=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(s)}</option>`;
const heading=(title,sub,right='')=>`<div class="line"><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div><div class="actions">${right}</div></div>`;
const confirmHelp=()=>confirm('Post a help request to everyone in Kinway? Only members with push enabled may receive a phone alert. Emergency services will not be called.');
let timeout;
function toast(msg){const el=document.querySelector('#toast');el.textContent=msg;clearTimeout(timeout);timeout=setTimeout(()=>el.textContent='',4800)}
async function api(b){
  if(demo)return demo(b);
  const r=await fetch(b?'action':'state',b?{method:'POST',headers:{'Content-Type':'application/json','X-Kinway':'1'},body:JSON.stringify(b),signal:AbortSignal.timeout(15000)}:{signal:AbortSignal.timeout(15000)});
  if(!r.ok){
    const msg=await r.text();
    if([401,403,503].includes(r.status)){stopGPS();root.textContent='Session unavailable. Reload to reconnect.';data=null}
    throw Error(msg.slice(0,180));
  }
  return r.json();
}
// Home Assistant's app panel keeps the ingress iframe at its own URL. Read the
// app route on first open and subscribe for later taps in that same iframe.
let alertView=null,queuedAlert='',lastAlert='';
function notificationBanner(){
 if(!alertView)return '';
 if(alertView.missing)return '<div class="notice" role="status">This alert has expired or is unavailable for this account.</div>';
 const {kind,uid,t,entry,active}=alertView;
 const descriptions={trip:'Drive finished',start:'Drive started',speed:'High speed',braking:'Hard braking',
  acceleration:'Rapid acceleration',battery:'Battery at 15% or lower',battery_low:'Battery below 10%',
  stale:'Location update overdue',test:'Test notification received'};
 return `<div class="alertFocus" role="status"><div class="line"><b>${esc(member(uid)?.name)}</b><small>${esc(stamp(t))}</small></div>
 <div>${esc(entry?.body||descriptions[kind])}</div>
 ${active?'<small>Drive in progress. The trip report will be available when it ends.</small>':''}</div>`;
}
function receiveAlertPath(path){
 const id=typeof path==='string'&&path.match(/\/open\/([0-9a-f]{32})\/?$/)?.[1];
 if(!id){lastAlert='';return}
 if(id===lastAlert)return;
 lastAlert=id;queuedAlert=id;
 if(data)void visitAlert();
}
function watchAlerts(){
 function readPath(){
   try{receiveAlertPath(window.parent.location.pathname)}catch{/* The panel can also send the route. */}
 }
 readPath();
 if(window.parent===window)return;
 window.addEventListener('message',e=>{
   if(e.origin!==location.origin||e.source!==window.parent||e.data?.type!=='home-assistant/properties')return;
   if(typeof e.data.route?.path==='string')receiveAlertPath(e.data.route.path);
 });
 window.parent.postMessage({type:'home-assistant/subscribe-properties'},location.origin);
 // Some older panels update the parent URL without forwarding app properties.
 try{
   const parentWindow=window.parent;
   const detach=new AbortController();
   for(const event of ['location-changed','popstate'])
     parentWindow.addEventListener(event,readPath,{signal:detach.signal});
   window.addEventListener('pagehide',()=>detach.abort(),{once:true});
 }catch{/* Use the route provided by the app panel. */}
 window.addEventListener('pageshow',readPath);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)readPath()});
}
async function visitAlert(){
 const id=queuedAlert;if(!id)return;
 queuedAlert='';
 let rev=++revision;
 try{
   const [fresh,alert]=await Promise.all([api(),api({type:'openAlert',id})]);
   if(rev!==revision||!data)return;
   if(fresh.me.id!==data.me.id){location.reload();return}
   if(!fresh.members.some(u=>u.id===alert.uid))throw Error('Member unavailable');
   data=fresh;alertView=alert;
   tab=alert.tab;trip=alert.trip||null;selected=alert.uid;filter='';route=[];viewport=null;
   const when=new Date((trip?.start??alert.t)*1000);
   day=new Date(+when-when.getTimezoneOffset()*60000).toISOString().slice(0,10);
   window.scrollTo(0,0);
   const opening=view();rev=revision;await opening;
   if(alertView!==alert||rev!==revision)return;
   if(trip){
     const index=trip.events.findIndex(e=>e.kind===alert.kind&&e.t===alert.t);
     if(index>=0)root.querySelector('[data-event="'+index+'"]')?.click();
   }
 }catch(e){
   if(!data||rev!==revision)return;
   alertView={missing:true};tab='Map';selected='';trip=null;route=[];viewport=null;
   render();
 }
}
function leaveAlert(){
 if(alertView&&window.parent!==window&&data?.appPath&&!demo){
   window.parent.postMessage({type:'home-assistant/navigate',path:data.appPath,options:{replace:true}},location.origin);
 }
 alertView=null;lastAlert='';
}
function stopGPS(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null}
async function change(b,msg){
  ++revision;data=await api(b);if(!self().sharing)stopGPS();
  if(msg)toast(msg);await view();
}
function quick(){return btn('check','I’m safe','subtle','check')+btn('help','Ask for help','danger','help')}
function feed(n=12){return `<div class="feed">${data.feed.slice(0,n).map(f=>{
  const u=member(f.uid);if(!u)return '';
  return `<div class="item row">${avatar(u)}<div class="flex"><div class="line"><b>${esc(u.name)}</b><small>${ago(f.t)}</small></div><p class="${['help','timer'].includes(f.kind)?'dangerText':''}">${esc(f.body)}</p></div></div>`
}).join('')||empty('Check-ins, messages and alerts will appear here.')}</div>`}
function mapBox(){return `<div class="map"><canvas aria-label="Location plot with north at the top"></canvas><div class="zoom"><button aria-label="Zoom in" data-act="in">+</button><button aria-label="Zoom out" data-act="out">−</button><button aria-label="Fit to points" data-act="fit">${icon('fit')}</button></div><div class="legend"><span id="coverage"></span>${esc(data.tiles||'Private grid · No street tiles')} · N ↑</div></div>`}
function status(u){
 if(!u.linked)return 'No phone linked';
 if(!u.sharing)return u.until?'Paused until '+clock(u.until):'Sharing off';
 if(!u.last)return 'Waiting for GPS';
 return (u.stale?'Last known · ':u.driving?'In transit · ':'')+(u.last.place||'Outside places');
}
function overview(){
 const u=member(selected),p=u?.last;
 return heading('Family map','Last reported positions · Updated every 15 seconds',quick())+
 `<div class="grid"><div class="stack">${mapBox()}
 ${u?`<div class="panel"><div class="line"><div><h2>${esc(u.name)}</h2><p>${esc(status(u))}</p></div>${btn('past','History','','History')}</div>
 ${p?`<p id="nearby"></p><p>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} · ±${Math.round(p.acc)} m · ${stamp(p.t)}</p>`:''}</div>`:''}
 <div class="panel"><div class="line"><h2>Recent activity</h2>${btn('nav:Family','See all','plain')}</div>${feed(4)}</div></div>
 <div class="stack"><div class="panel"><div class="line"><h2>Family members</h2>${btn('select:','Fit all','plain')}</div>
 ${data.members.map(v=>`<button class="item row ${selected===v.id?'chosen':''}" data-act="select:${v.id}">${avatar(v)}<span class="flex"><b>${esc(v.name)}${v.id===data.me.id?' (you)':''}</b><small>${esc(status(v))}</small><small>${v.last?ago(v.last.t):''}</small></span>${v.battery?chip(v.battery.v+'%',v.battery.v<=15?'alert':''):''}${icon('next')}</button>`).join('')}</div>
 <div class="panel"><h2>My location</h2><p>${self().sharing?'Your linked phone is sharing with everyone listed above.':'Sharing is off. Enable it in Settings after linking your phone.'}</p><div class="actions space">${self().sharing?btn('pause','Pause sharing')+btn('nav:Settings','Options','plain'):btn('nav:Settings',self().linked?'Review sharing':'Set up','primary')}</div></div>
 <div class="panel"><h2>Places</h2>${data.zones.map(z=>`<div class="item row">${icon('Map')}<span class="flex">${esc(z.name)}</span><small>${Math.round(z.radius)} m</small></div>`).join('')||empty('Choose Home Assistant zones in Settings.')}</div></div></div>`;
}
function family(){
 const u=self();
 return heading('Family','Private messages, check-ins and alerts',quick())+`<div class="grid"><div class="panel"><form class="actions" id="chat"><input class="flex" name="text" aria-label="Family message" placeholder="Message everyone…" required maxlength="400"><button class="primary">Send</button></form>${feed(120)}</div>
 <div class="stack"><div class="panel"><h2>Check-in timer</h2><p>${u.due?'Check in by '+stamp(u.due)+' to avoid an overdue alert.':'Let everyone know if you miss a check-in.'}</p>
 <div class="actions space">${u.due?btn('timer:0','Cancel timer'):`<select id="mins" aria-label="Timer duration">${[15,30,60,120,240].map(m=>option(m,dur(m*60),30)).join('')}</select>${btn('timer:start','Start timer','primary')}`}</div>
 ${data.members.filter(m=>m.due).map(m=>`<p>${esc(m.name)} · ${stamp(m.due)}</p>`).join('')}</div>
 <div class="notice">Help requests only appear here and on opted-in phones if delivery succeeds. This app cannot detect crashes, call emergency services or guarantee help. In an emergency, contact local emergency services directly.</div></div></div>`;
}
const kinds={speed:'High speed',braking:'Hard braking',acceleration:'Rapid acceleration',screen:'Screen wake'};
const totals=list=>list.reduce((s,d)=>({m:s.m+d.metres,t:s.t+d.end-d.start,peak:Math.max(s.peak,d.peak)}),{m:0,t:0,peak:0});
const stat=(name,n,unit='',note='')=>`<div class="panel"><small>${esc(name)}</small><div class="stat">${esc(n)} <span>${esc(unit)}</span></div><small>${esc(note)}</small></div>`;
function controls(current,all=false){return `<select id="person" aria-label="Member">${all?option('','Everyone',current):''}${data.members.map(m=>option(m.id,m.name,current)).join('')}</select>`}
function span(){
 const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-period+1);
 return {from:d.getTime()/1000,to:Math.floor(Date.now()/1000)+1}
}
const listTrips=()=>trips.filter(d=>!filter||d.uid===filter);
function events(list){
 return Object.entries(kinds).map(([k,v])=>{
   const eligible=list.filter(d=>k==='screen'?d.screenObserved:k==='speed'||d.paired>0);
   const n=eligible.reduce((a,d)=>a+d.events.filter(e=>e.kind===k).length,0);
   return `<div class="item line"><div><b>${v}</b><small>${k==='speed'?'Family threshold':k==='screen'?'Android sensor only':eligible.length+' of '+list.length+' trips sampled'}</small></div>${chip(eligible.length?n:'No data',n?'alert':'gray')}</div>`
 }).join('');
}
function drives(){
 const all=listTrips(),list=all.filter(d=>d.role!=='passenger'),s=totals(list),first=span().from;
 return heading('Driving report',date(first)+' – '+date(Date.now()/1000)+' · Trips by start date',
 controls(filter,true)+`<select id="period" aria-label="Report period">${[1,7,30,90,365].filter(v=>v<=data.settings.days||v===period).map(n=>option(n,n===1?'Today':'Last '+n+' days',period)).join('')}</select>`+btn('export','CSV','','download'))+
 `<div class="stats">${stat('Distance',dist(s.m),unit(),list.length+' trips')+stat('On the road',dur(s.t),'','Elapsed time')+stat('Top speed',list.length?speed(s.peak):'—',speedUnit(),'Observed or estimated')+stat('Average speed',s.t?speed(s.m/s.t):'—',speedUnit(),'Distance ÷ duration')}</div>
 <p>Includes ${list.filter(d=>d.role==='unknown').length} unclassified trips. Excludes ${all.length-list.length} marked passenger. Gaps can hide events and shorten distances.</p>
 <div class="grid"><div class="panel"><div class="line"><h2>Trip history</h2>${chip(all.length+' total','gray')}</div>
 ${all.slice(0,200).map(d=>{const u=member(d.uid);return `<button class="item row" data-act="trip:${trips.indexOf(d)}">${avatar(u)}<span class="flex"><b>${esc(d.from||'Start')} → ${esc(d.to||'End')}</b><small>${esc(u.name)} · ${stamp(d.start)}</small><small>${d.role==='unknown'?'Unclassified':d.role==='driver'?'Driver':'Passenger'}${d.sparse?' · Sparse GPS':''}</small>${Reports.badge(d)}</span><span class="right"><b>${dist(d.metres)} ${unit()}</b><small>${dur(d.end-d.start)}</small></span>${icon('next')}</button>`}).join('')||empty('No completed trips in this period. Check phone sharing in Settings.')}
 ${all.length>200?'<p>Newest 200 shown. CSV includes the full period.</p>':''}</div>
 <div class="stack">${Reports.scores(list)}${Reports.comparison()}<div class="panel"><h2>Driving events</h2>${events(list)}<p class="tiny space">Estimates only. Screen wakes can be caused by notifications. A zero count cannot establish safe driving.</p></div>
 <div class="panel"><h2>Distance by member</h2>${data.members.filter(u=>!filter||u.id===filter).map(u=>{
 const n=totals(list.filter(d=>d.uid===u.id)).m;return `<div class="space"><div class="line"><b>${esc(u.name)}</b><small>${dist(n)} ${unit()}</small></div><div class="bar"><i style="width:${s.m?100*n/s.m:0}%"></i></div></div>`
 }).join('')}</div></div></div>`;
}
function chart(d){
 const samples=route.filter(p=>p.s!=null);
 if(samples.length<2)return empty('Too few reported speed readings for a chart.');
 const max=Math.max(d.peak,d.limit,...samples.map(p=>p.s),1)*1.1;
 const y=v=>130-120*v/max;
 const path=samples.map((p,i)=>((!i||p.t-samples[i-1].t>30)?'M':'L')+(p.t-d.start)*600/(d.end-d.start)+' '+y(p.s)).join(' ');
 return `<svg class="chart" preserveAspectRatio="none" viewBox="0 0 600 140"><path stroke="#dae8de" d="M0 10h600M0 70h600M0 130h600"/><path stroke="#bd582a" stroke-dasharray="6 5" d="M0 ${y(d.limit)}h600"/><path fill="none" stroke="#16775e" stroke-linejoin="round" stroke-width="3" d="${path}"/></svg>
 <div class="line"><small>${clock(d.start)}</small><small>Threshold ${speed(d.limit)} ${speedUnit()}</small><small>${clock(d.end)}</small></div>`;
}
function detail(){
 const d=trip,u=member(d.uid);
 return heading((d.from||'Start')+' → '+(d.to||'End'),u.name+' · '+stamp(d.start)+' – '+clock(d.end),btn('nav:Drives','All trips','','back')+(tab==='History'?btn('dayView','Day history'):''))+
 `<div class="stats">${stat('Distance',dist(d.metres),unit())+stat('Duration',dur(d.end-d.start))+stat('Top speed',speed(d.peak),speedUnit())+stat('Average speed',speed(d.metres/(d.end-d.start)),speedUnit())}</div>
 <div class="grid"><div class="stack">${mapBox()}${Reports.player()}<div class="panel"><h2>Route evidence</h2><p>Dots are phone fixes. Lines connect samples. Dashed sections have gaps over 30 seconds. Missing turns cannot be reconstructed.</p>
 ${data.atlas?.vector?'<div class="space"><h3>Likely streets</h3><p>Nearby road names estimated locally. Parallel roads, tunnels and junctions can be ambiguous. Select a street to zoom in.</p><div id="roads">Reading offline map…</div></div>':''}</div><div class="panel"><h2>Reported speed · ${speedUnit()}</h2>${chart(d)}<p>Lines break at 30-second gaps. The summary may also use estimated speeds between GPS points.</p></div></div>
 <div class="stack">${Reports.review(d)}<div class="panel"><h2>Trip role</h2>${u.id===data.me.id?`<div class="actions space">${['driver','passenger','unknown'].map((r,i)=>btn('role:'+r,['Driver','Passenger','Unsure'][i],d.role===r?'selected':'')).join('')}</div>`:`<p>${d.role==='unknown'?'Unclassified':esc(d.role)}</p>`}</div>
 <div class="panel"><h2>Event timeline</h2>${Reports.timeline(d)}
 <p>${route.length} GPS points · ${d.sparse} sparse or low-accuracy segments · ${d.paired} speed pairs suitable for acceleration estimates.</p>${!d.paired?'<p class="dangerText">Braking and acceleration unavailable.</p>':''}</div></div></div>`;
}
function history(){
 return heading('Location history','Recorded GPS points · '+data.settings.days+' days retained',controls(selected)+`<input aria-label="History date" type="date" id="day" value="${day}">`+btn('points','CSV','','download'))+
 `<div class="grid"><div class="stack">${mapBox()}<p>${route.length} points. Dashed lines indicate gaps over 30 seconds. The actual route between fixes is unknown.</p></div>
 <div class="panel"><h2>Timeline</h2>${route.filter((p,i)=>!i||i===route.length-1||p.place!==route[i-1].place||p.t-route[i-1].t>300).reverse().slice(0,200).map(p=>`<div class="item row">${icon('Map')}<div class="flex"><b>${esc(p.place||'Outside places')}</b><small>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</small></div>${clock(p.t)}</div>`).join('')||empty('No recorded locations on this date.')}</div></div>`;
}
function mapSettings(){
 return `<section id="mapsPanel" class="panel"><div class="line"><h2>Offline street maps</h2><span id="storage"></span></div>
 ${demo?'<div class="notice space">Preview only. Downloads are simulated. The sample map shows Charlottetown, Prince Edward Island.</div>':''}
 <p>Choose a region to store on your Home Assistant server. Canadian maps are built locally from OpenStreetMap data.</p>
 <div class="form space"><label>Map collection<select id="collection"><option value="ca">Canada</option><option value="all">All regions</option></select></label>
 <label>Find a region<input id="regionQuery" type="search" placeholder="Province or territory" spellcheck="false" autocomplete="off"></label></div>
 <label class="space">Region<select id="region"><option value="">Loading regions…</option></select></label>
 <p class="tiny">Checking size or downloading contacts Geofabrik with your server’s IP and the selected region. No phone locations or trips are sent.</p>
 <div id="mapControls" class="actions space"></div><div id="mapProgress" role="status" aria-live="polite"></div>
 <div id="installedMaps"></div>
 <small class="space">© OpenStreetMap contributors · ODbL 1.0 · Geofabrik extracts · openstreetmap.org/copyright</small></section>`;
}
const fileSize=value=>value>=1e9?(value/1e9).toFixed(2)+' GB':(value/1e6).toFixed(1)+' MB';
function initMaps(){
 const panel=root.querySelector('#mapsPanel');if(!panel)return;
 const el=id=>panel.querySelector('#'+id),region=el('region'),query=el('regionQuery'),collection=el('collection');
 let entries=[],state,timeout,serial=0,working=false;
 const request=(op,id)=>api({type:'maps',op,id});
 function filter(){
   const last=region.value,plain=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const words=plain(query.value).trim().split(/\s+/);
   const rows=entries.filter(r=>(collection.value==='all'||r.group==='Canada')&&words.every(v=>plain(r.group+' '+r.name).includes(v)));
   region.replaceChildren(new Option(rows.length?'Select from '+rows.length+' regions':'No matches. Try All regions.',''));
   for(const r of rows)region.add(new Option(r.name+' · '+r.group,r.id));
   if(rows.some(r=>r.id===last))region.value=last;
   else if(rows.length===1)region.selectedIndex=1;
   controls();
 }
 function controls(){
   const existing=state?.installed.some(i=>i.id===region.value);
   el('mapControls').innerHTML=btn('map-size','Check size')+btn('map-start',existing?'Update map':'Download map','primary','download');
   for(const b of el('mapControls').querySelectorAll('button'))b.disabled=!region.value||!!state?.busy||working;
   for(const f of [region,query,collection])f.disabled=working;
 }
 function show(s){
   state=s;
   el('storage').innerHTML=chip(fileSize(s.free)+' free','gray');
   const j=s.job,phases={connecting:'Connecting',download:'Downloading',build:'Building street map',verify:'Checking map',ready:'Activating',installed:'Installed',error:'Could not install',cancelled:'Cancelled',cancelling:'Cancelling'};
   el('mapProgress').innerHTML=j?`<div class="space"><div class="line"><b>${esc(entries.find(r=>r.id===j.id)?.name)} · ${esc(phases[j.phase])}</b>${s.busy?btn('map-cancel','Cancel','danger'):''}</div>
     ${s.busy&&j.total?'<progress style="width:100%" value="'+j.done+'" max="'+j.total+'"></progress><small>'+Math.floor(100*j.done/j.total)+'% · '+(j.phase==='build'?(j.roads||0).toLocaleString()+' road segments':fileSize(j.done)+' of '+fileSize(j.total))+'</small>':''}
     ${j.message?'<p class="dangerText">'+esc(j.message)+'</p>':''}
     ${s.busy?'<small>You can leave Settings. Keep Kinway running.</small>':''}</div>`:'';
   el('installedMaps').innerHTML='<h3 class="space">Installed maps</h3>'+s.installed.map(i=>`<div class="item line"><div class="flex"><b>${esc(i.name)}</b><small>${fileSize(i.size)} · ${new Date(i.date).toLocaleDateString()}</small></div>${s.busy?'':btn('map-remove:'+i.id,'Remove','plain')}</div>`).join('')+
    (s.legacy?'<p>'+s.legacy+' additional map file(s) in app configuration.</p>':s.installed.length?'':'<p>No maps installed yet.</p>');
   controls();
 }
 async function refresh(op='status',id){
   if(!panel.isConnected)return;
   const rev=++serial;clearTimeout(timeout);
   try{
    const s=await request(op,id);
    if(!panel.isConnected||rev!==serial)return;
    if(s.regions){entries=s.regions;filter()}
    show(s);
    if(s.busy)timeout=setTimeout(()=>refresh(),1200);
   }catch(err){
    if(!panel.isConnected||rev!==serial)return;
    el('mapProgress').textContent=err.message;
    timeout=setTimeout(()=>refresh(entries.length?'status':'list'),5000);
   }
 }
 panel.onclick=async e=>{
   const target=e.target.closest('[data-act]');if(!target)return;
   e.stopPropagation();
   const [cmd,custom]=target.dataset.act.split(':'),id=custom||region.value;
   const r=entries.find(x=>x.id===id);
   if(cmd==='map-cancel'){await refresh('cancel',state.job.id);return}
   if(!r||working)return;
   if(cmd==='map-remove'){
     if(confirm('Remove the offline map for '+r.name+'? Saved trips and location records will stay.'))await refresh('remove',id);
     return;
   }
   working=true;controls();
   const progress=el('mapProgress');progress.textContent='Checking file size and available storage…';
   try{
     const result=await request('size',id);
     if(!panel.isConnected)return;
     const note=fileSize(result.size)+' download. Allow '+fileSize(result.required)+' free including temporary space and a safety margin.';
     if(result.free<result.required){progress.textContent='Insufficient storage. '+note;return}
     progress.textContent=note;
     if(cmd==='map-start'&&confirm('Download '+r.name+' from Geofabrik? '+note+(r.group==='Canada'?' Local processing may take several minutes or longer.':'')))await refresh('start',id);
   }catch(err){progress.textContent=err.message}
   finally{working=false;controls()}
 };
 query.oninput=filter;region.onchange=controls;
 collection.onchange=()=>{query.value='';query.placeholder=collection.value==='ca'?'Province or territory':'Country, state or region';filter()};
 refresh('list');
}

function settings(){
 const me=self(),s=data.setup,c=data.settings;
 const picker=(p,id,k,title,arr)=>`<label>${title}<select name="${id}-${k}">${option('','None',p[k])+[...new Set([...arr,p[k]])].filter(Boolean).map(v=>option(v,v,p[k])).join('')}</select></label>`;
 const card=['type: conditional','conditions:','  - condition: user','    users:',...data.members.map(u=>'      - '+JSON.stringify(u.id)),'card:','  type: button','  name: Kinway','  icon: mdi:map-marker-account','  tap_action:','    action: navigate','    navigation_path: '+data.appPath].join('\n');
 return heading('Settings',data.me.name+' · '+(data.me.admin?'Administrator':'Family member'))+
 `<div class="grid"><div class="stack">${PhoneAlerts.panel()}${s&&!demo?KinwayBackup.panel():''}${s?mapSettings():''}<div class="panel"><div class="line"><h2>My location</h2>${chip(status(me),me.sharing?'':'gray')}</div>
 <p>Everyone with access, including future members, can see shared locations, saved trips and messages. Pausing hides your last pin and stops new recording here. Home Assistant may still track your phone separately.</p>
 ${data.phone?'<p>Linked phone · '+esc(data.phone)+'</p>':''}
 ${data.eventAlias&&data.phone?`<details><summary>Home Assistant events · ${data.events?'On':'Off'}</summary>
 <p>While sharing, send zone IDs, driving events, trip totals, GPS rating, score and low battery alerts to Home Assistant as <b>${esc(data.eventAlias)}</b>. Other users and integrations may see or retain these events outside Kinway. No coordinates or messages are included.</p>
 <div class="space">${btn('events',data.events?'Disable events':'Enable events','subtle')}${data.events&&me.sharing?btn('testEvent','Send test event'):''}</div></details>`:''}
 ${data.notify?'<p>Alert target · '+esc(data.notify)+'</p>':''}
 ${data.canPush&&me.sharing?'<div class="space" id="locatePhone" '+(data.push?'':'hidden')+'>'+btn('locate','Request my phone location','subtle','Map')+'</div>':''}
 <div class="actions space">${!me.linked?'Ask an administrator to link your phone below.':me.sharing?btn('hour','Pause 1 hour')+btn('pause','Pause indefinitely'):btn('share','Start sharing','primary')}</div>
 ${me.sharing?`<details><summary>Extra foreground GPS</summary><p>Use only while parked or as a passenger. Uses this device while the page is open and awake. Requires location permission and a secure connection. Browser or iOS restrictions may interrupt recording.</p><div class="actions space">${btn('gps',watch===null?'Start foreground GPS':'Stop foreground GPS','subtle')}</div></details>`:''}
 <details><summary>Delete my records</summary><p>Stops sharing and clears your locations, trips, timer and posts in Kinway. Backups, exports and Home Assistant data are separate.</p><div class="space">${btn('erase:'+me.id,'Erase my data','danger')}</div></details></div>
 ${s?`<form id="setup" class="stack"><div class="panel"><h2>Access & phones</h2><p>Administrators always have access. Allow only trusted users. Assign each consenting person their own GPS tracker. Changing sensors pauses their sharing.</p>
 ${s.users.map(u=>{const p=s.people[u.id]||{};return `<details open><summary>${esc(u.name)} · ${u.admin?'Admin':p.allow?'Allowed':'Blocked'} · ${u.id.slice(-6)}</summary>
 ${u.admin?'':`<label class="check space"><input type="checkbox" name="${u.id}-allow" ${p.allow?'checked':''}>Allow access to Kinway</label>`}
 <div class="form space">${picker(p,u.id,'tracker','GPS device tracker',s.trackers)+picker(p,u.id,'battery','Battery percentage · optional',s.sensors)+picker(p,u.id,'screen','Interactive screen · optional',s.screens)+picker(p,u.id,'notify','Notify this person’s phone · optional',s.mobile)}</div>
 <div class="form space">
 <label>High speed · km/h<input type="number" step="any" min="20" max="250" placeholder="Family default" name="${u.id}-limit" value="${esc(p.limit)}"></label>
 <label>Hard braking · m/s²<input type="number" step="any" min="1" max="10" placeholder="2.7" name="${u.id}-brake" value="${esc(p.brake)}"></label>
 <label>Rapid acceleration · m/s²<input type="number" step="any" min="1" max="10" placeholder="2.7" name="${u.id}-accel" value="${esc(p.accel)}"></label>
 <label>Automation alias · optional<input name="${u.id}-alias" maxlength="32" placeholder="driver_one" pattern="[a-z][a-z0-9_]{0,31}" value="${esc(p.alias)}"></label></div>
 <p class="tiny">Leave thresholds blank for defaults. Changes apply to new trips. Aliases must be unique and start with a lowercase letter. Members enable events themselves.</p>
 ${u.id!==me.id?btn('erase:'+u.id,'Erase saved records','plain'):''}</details>`}).join('')}
 </div><div class="panel"><h2>Places & reports</h2><p>Choose zones for arrival and departure alerts. All members can see the selected zones.</p>
 <div class="stack space">${s.zones.map(z=>`<label class="check"><input type="checkbox" name="zone" value="${esc(z.id)}" ${c.zones.includes(z.id)?'checked':''}>${esc(z.name)} · ${Math.round(z.radius)} m</label>`).join('')||'Create zones in Home Assistant first.'}</div>
 <div class="form space"><label>Display units<select name="units">${option('km','Kilometers',unit())+option('mi','Miles',unit())}</select></label>
 <label>High speed (km/h)<input name="limit" type="number" required min="20" max="250" step="any" value="${c.limit}"></label>
 <label>Keep history (days)<input name="days" type="number" required min="1" max="365" value="${c.days}"></label>
 <label>Stale after (minutes)<input name="stale" type="number" required min="5" max="1440" value="${c.stale}"></label></div>
 <button class="primary space">Save family settings</button></div></form>`:''}</div>
 <div class="stack">
 ${s?`<div class="panel"><h2>Dashboard visibility</h2><p>Leave Show in sidebar off. Save access above, then paste this into a Manual dashboard card. Replace the card after changing access. The server checks every request independently.</p>${data.appPath?'<pre>'+esc(card)+'</pre>'+btn('copy','Copy card','subtle'):'<p>Waiting for the app ID from Supervisor. Reopen Settings in a minute.</p>'}</div>`:''}
 <div class="panel"><h2>Home Assistant automations</h2>
 <p>${s?'Assign an alias to a linked member and save. Each member can opt in under My location.':'Ask an administrator for an alias. Then enable events under My location.'} Location sharing must also be on.</p>
 <p>Use event type <b>kinway_event</b> with the member alias and a kind. Available kinds include arrived, departed, trip_ended, battery_low, speed, braking and acceleration.</p>
 <details><summary>Example arrival trigger</summary><pre>triggers:
  - trigger: event
    event_type: kinway_event
    event_data:
      member: "${esc(data.eventAlias||'driver_one')}"
      kind: arrived
      zone: zone.home</pre><p>Use a selected zone ID. See the app documentation for notification and lighting examples. A battery event fires below 10%.</p></details>
 <p class="tiny">Home Assistant may store or forward events outside Kinway’s access controls. Pausing sharing stops future events. Restoring a backup resets opt-in.</p></div>
 <div class="panel"><h2>Phone setup</h2><p>Grant the Companion app precise background location and a secure connection to your server away from home. Sign in with a separate account per person.</p><p>Android users can enable high accuracy during a car Bluetooth connection. iPhones may send widely spaced updates.</p><p>Restart Kinway to discover newly added phones, sensors and zones.</p></div>
 <div class="panel"><h2>Local storage</h2><p>Map viewing and street matching use only files on your server. History stays in the app database.</p>
 ${data.atlas?.skipped?'<p>Some map files were incompatible. Downloaded vector maps take priority over legacy raster files.</p>':''}
 ${!s?'<p>Ask an administrator to download your region.</p>':''}</div></div></div>`;
}
function render(){
 if(!data)return;
 root.innerHTML=(demo?'<div class="strip">Interactive sample · Fictional trips and locations · Changes reset on reload</div>':'')+
 `<header><div><div class="brand">${logo}Kinway</div><nav>${['Map','Drives','History','Family','Settings'].map(n=>btn('nav:'+n,n,tab===n?'active':'',n)).join('')}</nav><div class="who">${avatar(self())}<span class="flex">${esc(self().name)}</span></div></div></header><main>
 ${notificationBanner()}
 ${data.eventError&&data.events?'<div class="notice">An automation event failed recently. Check your Home Assistant connection.</div>':''}
 ${data.pushError?'<div class="notice">A notification request failed recently. Check your phone settings.</div>':''}
 ${watch!==null?'<div class="notice">Foreground GPS is on. Stop it in Settings.</div>':''}
 ${({Map:overview,Drives:trip?detail:drives,Family:family,History:trip?detail:history,Settings:settings})[tab]()}</main>`;
 PhoneAlerts.init();
 if(!demo)KinwayBackup.init();
 initMaps();Reports.init();drawMap();
}
const localDay=()=>{let d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
async function view(){
 const rev=++revision;
 if(tab==='Drives'&&!trip){
   period=Math.min(period,data.settings.days);
   const report=await api({type:'report',...span()});if(rev!==revision)return;
   trips=report.flatMap(r=>r.trips.map(d=>({...d,uid:r.uid}))).sort((a,b)=>b.start-a.start);
 }
 if(tab==='History'||trip){
   if(!member(selected))selected=data.me.id;
   if(!day)day=localDay();
   const a=new Date(day+'T00:00:00'),b=new Date(a);b.setDate(a.getDate()+1);
   const points=await api({type:'route',uid:trip?trip.uid:selected,from:trip?trip.start:a/1000,to:trip?trip.end:b/1000-1});
   if(rev!==revision)return;
   route=points;
 }
 render();
}
function csv(rows,name){
 const body=rows.map(row=>row.map(v=>{let s=String(v??'');if(typeof v==='string'&&/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'text/csv;charset=utf-8'}));a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function gps(){
 if(watch!==null){stopGPS();render();return}
 if(demo||!navigator.geolocation)throw Error('GPS unavailable here.');
 watch=navigator.geolocation.watchPosition(async({coords:c,timestamp})=>{
   if(Date.now()-pointAt<2000||Date.now()-timestamp>10000)return;
   pointAt=Date.now();
   try{await api({type:'fix',point:{latitude:c.latitude,longitude:c.longitude,gps_accuracy:c.accuracy,speed:c.speed}})}
   catch(e){toast(e.message)}
 },e=>{stopGPS();toast(e.message);render()},{enableHighAccuracy:true,timeout:30000,maximumAge:0});
 render();
}
root.onclick=async e=>{
 const target=e.target.closest('[data-act]');if(!target)return;
 const [act,v]=target.dataset.act.split(':');
 try{
 switch(act){
   case 'dayView':leaveAlert();trip=null;viewport=null;await view();break;
   case 'nav':leaveAlert();tab=v;trip=null;selected='';window.scrollTo(0,0);data=await api();await view();break;
   case 'select':leaveAlert();selected=v;viewport=null;render();break;
   case 'past':leaveAlert();tab='History';day=localDay();await view();break;
   case 'trip':trip=trips[+v];window.scrollTo(0,0);await view();break;
   case 'role':await api({type:'role',t:trip.start,role:v});trip.role=v;render();break;
   case 'in':case 'out':case 'fit':zoomMap(act);break;
   case 'share':if(confirm('Share your linked phone location, sensor readings and trips with everyone in Kinway?'))await change({type:'sharing',on:true},'Sharing enabled. Waiting for the next phone update.');break;
   case 'hour':case 'pause':await change({type:'sharing',on:false,hour:act==='hour'},'Sharing paused');break;
   case 'check':await change({type:'check'},'Check-in posted');break;
   case 'help':if(confirmHelp())await change({type:'help'},'Help request posted. Delivery is unconfirmed.');break;
   case 'timer':await change({type:'timer',minutes:v==='start'?+document.querySelector('#mins').value:0});break;
   case 'erase':if(confirm('Permanently erase Kinway records for '+(data.setup?.users.find(m=>m.id===v)?.name||self().name)+' and stop sharing?'))await change({type:'erase',uid:v},'Records erased');break;
   case 'testEvent':if(demo)toast('Sample only. No event sent.');else {await api({type:'testEvent'});toast('Home Assistant accepted the test event.')}break;
   case 'events':if(data.events||confirm('Send your activity to Home Assistant outside Kinway’s access controls while sharing?'))await change({type:'events',on:!data.events},'Automation preferences updated');break;
   case 'locate':await change({type:'locate'},'Location requested. The phone may take time to respond.');break;
   case 'gps':gps();break;
   case 'copy':await navigator.clipboard.writeText(root.querySelector('[data-act="copy"]').parentElement.querySelector('pre').textContent);toast('Card copied');break;
   case 'export':csv([['Member','Start UTC','End UTC','From','To','Role','Distance '+unit(),'Peak '+speedUnit(),'Mean '+speedUnit(),'Sparse segments','Valid speed pairs','GPS rating','Driving score','High speed '+speedUnit(),'Braking m/s²','Acceleration m/s²',...Object.values(kinds)],...listTrips().map(d=>[member(d.uid).name,new Date(d.start*1000).toISOString(),new Date(d.end*1000).toISOString(),d.from,d.to,d.role,dist(d.metres),speed(d.peak),speed(d.metres/(d.end-d.start)),d.sparse,d.paired,KinwayMetrics.assess(d).quality,KinwayMetrics.assess(d).score??'N/A',speed(d.limit),d.brake??2.7,d.accel??2.7,...Object.keys(kinds).map(k=>k==='screen'&&!d.screenObserved||['braking','acceleration'].includes(k)&&!d.paired?'N/A':d.events.filter(e=>e.kind===k).length)])],'kinway-trips');break;
   case 'points':csv([['Time UTC','Latitude','Longitude','Accuracy m','Speed m/s','Place'],...route.map(p=>[new Date(p.t*1000).toISOString(),p.lat,p.lon,p.acc,p.s,p.place])],'kinway-'+day);break;
 }
 }catch(err){toast(err.message)}
};
root.onchange=async e=>{
 const {id,value}=e.target;
 if(id==='person'){if(tab==='Drives')filter=value;else selected=value}
 else if(id==='period')period=+value;
 else if(id==='day'&&value)day=value;
 else return;
 leaveAlert();try{await view()}catch(err){toast(err.message)}
};
root.onsubmit=async e=>{
 e.preventDefault();const f=new FormData(e.target);
 try{
 if(e.target.id==='chat'){await change({type:'message',text:f.get('text')});return}
 const settings={days:+f.get('days'),limit:+f.get('limit'),units:f.get('units'),stale:+f.get('stale'),zones:f.getAll('zone'),people:{}};
 if(settings.days<data.settings.days&&!confirm('This will immediately delete older records. Continue?'))return;
 for(const u of data.setup.users){
 const get=k=>f.get(u.id+'-'+k);
 settings.people[u.id]={alias:get('alias').trim(),limit:+get('limit')||null,accel:+get('accel')||null,brake:+get('brake')||null,allow:!!get('allow'),tracker:get('tracker'),screen:get('screen'),battery:get('battery'),notify:get('notify'),push:data.setup.people[u.id]?.push};
 }
 await change({type:'configure',settings},'Family settings saved');
 }catch(err){toast(err.message)}
};
let zoomMap=()=>{},resize,viewport,tileVersion;
function drawMap(){
 if(tileVersion!==data.mapVersion){KinwayStreets.clear();tileVersion=data.mapVersion;viewport=null}
 resize?.disconnect();
 const canvas=root.querySelector('canvas');if(!canvas)return;
 const ctx=canvas.getContext('2d'),live=tab==='Map';
 const people=live?data.members.filter(m=>m.last):[];
 const points=live?people.map(m=>m.last):route;
 const pin=tab==='History'&&!trip&&alertView?.entry?points.find(p=>p.t===alertView.t):null;
 const focus=pin||(live&&member(selected)?.last);
 const coords=focus?[focus]:points.length?points:data.zones.length?data.zones:data.atlas?.center?[data.atlas.center]:[];
 const project=KinwayStreets.project;
 const xy=coords.map(project);
 let z=14,cx=.5,cy=.5,w,h,down;
 const key=tab+selected+day+(trip?.start||'');
 let frame=0;
 const refresh=()=>{if(canvas.isConnected&&!frame)frame=requestAnimationFrame(()=>{frame=0;paint()})};
 const alive=()=>canvas.isConnected;
 const focusPoint=p=>{[cx,cy]=project(p);z=17;viewport={key,cx,cy,z};paint();canvas.scrollIntoView({block:'center'})};
 const replay=trip?Reports.attach(canvas,refresh,focusPoint):null;
 const roads=root.querySelector('#roads'),nearby=root.querySelector('#nearby');
 if(data.atlas?.vector&&(roads||nearby)){
   const samples=roads?route:focus?[focus]:[];
   KinwayStreets.lookup(samples,data.atlas.max,alive).then(matches=>{
     if(!alive())return;
     if(nearby){nearby.textContent=matches.length?'Near '+matches[0].name+' · estimated':'No unambiguous nearby street';return}
     const groups=[];
     for(const m of matches){
       const previous=groups.at(-1);
       if(previous&&previous.name===m.name&&previous.limit===m.limit&&m.p.t-previous.end<=30&&previous.items.at(-1).i+1===m.i){
         previous.end=m.p.t;previous.n++;previous.items.push(m);
       }else groups.push({...m,n:1,end:m.p.t,items:[m]});
     }
     const reliable=groups.filter(g=>g.n>=2);
     replay?.setRoads(reliable);
     roads.replaceChildren();
     const info=document.createElement('p');info.className='tiny';
     info.textContent='Mapped limits are estimates from your offline file. Only consecutive, clear matches are compared. Signs and conditions can change. Update older Canadian maps for speed tags.';
     roads.append(info);
     if(!reliable.length)roads.append(' Too few clear matches. Use the GPS dots on the map.');
     for(const g of reliable){
       const el=document.createElement('button');el.className='item row';el.type='button';
       const speeds=g.items.filter(m=>m.p.s!=null);
       const over=g.limit?speeds.filter(m=>m.p.s*3.6>g.limit).length:0;
       const text=g.limit?'Mapped '+speed(g.limit/3.6)+' '+speedUnit()+' · '+(speeds.length?over+' of '+speeds.length+' readings above':'No measured speeds'):'Limit unavailable';
       el.innerHTML='<span class="flex"><b>'+esc(g.name)+'</b><small>'+clock(g.p.t)+' · '+g.n+' matching fixes</small><small>'+esc(text)+'</small></span>'+icon('Map');
       el.onclick=()=>focusPoint(g.p);
       roads.append(el);
     }
   });
 }
 function fit(){
   if(!xy.length)return;
   let a=1,b=0,c=1,d=0;
   for(const [x,y] of xy){a=Math.min(a,x);b=Math.max(b,x);c=Math.min(c,y);d=Math.max(d,y)}
   cx=(a+b)/2;cy=(c+d)/2;
   const scale=Math.min((w-120)/(256*(b-a)),(h-115)/(256*(d-c)));
   z=!points.length&&!data.zones.length?Math.min(8,data.atlas.max):Math.max(0,Math.min(16,Math.floor(Math.log2(scale))));
 }
 function paint(){
   if(!canvas.isConnected||!w)return;
   const scale=256*2**z;
   const pos=p=>{const [x,y]=project(p);return [(x-cx)*scale+w/2,(y-cy)*scale+h/2]};
   const mpp=40075017/scale/Math.cosh(Math.PI*(1-2*cy));
   ctx.fillStyle='#e6eee6';ctx.fillRect(0,0,w,h);
   ctx.strokeStyle='#cfdfd3';ctx.lineWidth=1;
   for(let i=(w/2-cx*scale)%48;i<w;i+=48){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,h);ctx.stroke()}
   for(let i=(h/2-cy*scale)%48;i<h;i+=48){ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(w,i);ctx.stroke()}
   if(data.atlas&&coords.length){
     const message=KinwayStreets.paint(ctx,data.atlas,cx,cy,z,w,h,refresh);
     root.querySelector('#coverage').textContent=message?message+' · ':'';
   }
   function circle(x,y,r,fill,stroke,width=1){
     ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
     if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
   }
   function label(x,y,s,col='#36564a',bg='#fff'){
     ctx.font='600 12px Segoe UI, sans-serif';ctx.textAlign='center';
     s=s.slice(0,26);const r=ctx.measureText(s).width/2+8;
     ctx.beginPath();ctx.roundRect(x-r,y-11,r*2,22,8);ctx.fillStyle=bg;ctx.fill();ctx.fillStyle=col;ctx.fillText(s,x,y+4);
   }
   for(const zone of data.zones){
     const [x,y]=pos(zone);circle(x,y,Math.max(5,zone.radius/mpp),'#389b6925','#41956e',1.5);
     if(live)label(x,y+31,zone.name);
   }
   if(live){
     const pins=[];
     for(const u of people.slice().sort((a,b)=>Number(a.id===selected)-Number(b.id===selected))){
       let [x,y]=pos(u.last);
       circle(x,y,Math.min(110,Math.max(26,u.last.acc/mpp)),color(u)+'23');
       while(pins.some(([i,j])=>Math.hypot(x-i,y-j)<43))x+=46;
       pins.push([x,y]);circle(x,y,20,color(u),'white',3);
       ctx.fillStyle='white';ctx.textAlign='center';ctx.font='bold 14px Segoe UI, sans-serif';ctx.fillText(initials(u),x,y+5);
       label(x,y-36,u.name+(u.stale?' · stale':''));
     }
   }else if(points.length){
    ctx.lineCap='round';ctx.lineJoin='round';
    for(const [stroke,width] of [['white',7],['#197763',3.8]]){
     ctx.lineWidth=width;ctx.strokeStyle=stroke;
     for(let i=1;i<points.length;i++){
      const gap=points[i].t-points[i-1].t;if(gap>300)continue;
      if(trip&&width<7)ctx.strokeStyle=Reports.segment(points[i-1],points[i]);
      ctx.setLineDash(gap>30?[5,6]:[]);ctx.beginPath();ctx.moveTo(...pos(points[i-1]));ctx.lineTo(...pos(points[i]));ctx.stroke();
     }
     ctx.setLineDash([]);
    }
    if(trip||z>=14)for(const p of points){
     const [x,y]=pos(p);
     if(x>=0&&y>=0&&x<w&&y<h)circle(x,y,2.7,'#fff','#125541',1.6);
    }
    for(const i of new Set([0,points.length-1])){
     const [x,y]=pos(points[i]);circle(x,y,8,i?'#c35c3d':'#146653','white',3);
     label(x,y+(i?22:-22),(i?'End':'Start')+(points[i].place?' · '+points[i].place:''));
    }
    if(pin){
      const [x,y]=pos(pin);circle(x,y,9,'#265cc5','white',3);
      label(x,y-26,clock(pin.t),'white','#265cc5');
    }
    replay?.draw(pos,circle,label);
   }
   if(!points.length)label(w/2,h/2,live?'Waiting for shared GPS':'No GPS for this date');
   if(coords.length){
     const n=10**Math.floor(Math.log10(mpp*100)),len=[5,2,1].find(i=>i*n<=mpp*100)*n;
     ctx.strokeStyle='#38564e';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(20,19);ctx.lineTo(20+len/mpp,19);ctx.stroke();
     ctx.fillStyle='#29493e';ctx.font='12px Segoe UI, sans-serif';ctx.textAlign='left';ctx.fillText(len>=1000?len/1000+' km':len+' m',20,35);
   }
 }
 function size(){
   w=canvas.clientWidth;h=canvas.clientHeight;const ratio=Math.min(2,window.devicePixelRatio||1);
   canvas.width=w*ratio;canvas.height=h*ratio;ctx.scale(ratio,ratio);
   if(viewport?.key===key)({cx,cy,z}=viewport);else fit();
   paint();
 }
 zoomMap=act=>{
   if(act==='fit'){viewport=null;fit()}
   else {z=Math.min(19,Math.max(0,z+(act==='in'?1:-1)));viewport={key,cx,cy,z}}
   paint();
 };
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);down=[e.clientX,e.clientY,cx,cy]};
 canvas.onpointermove=e=>{
   if(!down)return;
   cx=Math.min(1,Math.max(0,down[2]+(down[0]-e.clientX)/(256*2**z)));
   cy=Math.min(1,Math.max(0,down[3]+(down[1]-e.clientY)/(256*2**z)));
   viewport={key,cx,cy,z};paint();
 };
 canvas.onpointerup=canvas.onpointercancel=()=>{down=null};
 resize=new ResizeObserver(size);resize.observe(canvas);size();
}
async function poll(){
 const rev=revision;
 try{
  const fresh=await api();lastConnection=Date.now();if(rev!==revision)return;
  const first=!data;
  if(!first&&fresh.me.id!==data.me.id){location.reload();return}
  if(first){data=fresh;if(queuedAlert)await visitAlert();else await view();return}
  if(!fresh.members.find(m=>m.id===fresh.me.id)?.sharing)stopGPS();
  if(data.me.admin!==fresh.me.admin||data.members.map(m=>m.id).join()!=fresh.members.map(m=>m.id).join()){
    leaveAlert();data=fresh;tab='Map';trip=null;filter='';selected='';await view();return;
  }
  if(tab==='Settings'||document.activeElement?.matches('input,textarea,select'))return;
  const changed=data.mapVersion!==fresh.mapVersion;data=fresh;
  if(changed||tab==='Map'||tab==='Family')render();
 }catch(e){toast('Could not refresh. '+e.message)}
 finally{
   const bar=document.querySelector('#connection');
   if(bar)bar.hidden=!!data&&Date.now()-lastConnection<40000;
 }
}
let lastConnection=0;
if(!demo)watchAlerts();
poll();timer=setInterval(poll,15000);
window.addEventListener('pagehide',stopGPS);
