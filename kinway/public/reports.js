'use strict';
const Reports=(()=>{
 const {assess,summarize,periods,locate}=KinwayMetrics;
 let mode='week';
 function badge(d){
   const a=assess(d);
   return chip(a.score===null?a.quality+' GPS · No score':a.quality+' GPS · '+a.score+'/100',a.score===null?'gray':'');
 }
 const explain=`<details><summary>How scores work</summary>
 <p>Each trip starts at 100. Subtract 8 per high speed episode, 6 per hard brake and 4 per rapid acceleration, down to zero. The speed trigger is the member’s threshold, independent of mapped road limits. Screen wakes are excluded.</p>
 <p>A score requires at least 500 m, 60 seconds and 10 usable speed pairs. At least 70% of moving segments must have usable pairs, with at most 5% sparse segments. New trips also require 70% time coverage. Older trips use segment counts and a duration check.</p>
 <p>Scores describe observed events only. Missing samples can hide hazards. These estimates cannot establish safe driving. Averages are distance weighted and exclude passengers and unscored trips. Unclassified trips count until marked passenger.</p></details>`;
 function scores(list){
   const s=summarize(list);
   return `<section class="panel"><div class="line"><h2>Driving score</h2>${chip(s.score===null?'Insufficient data':s.score+' / 100',s.score===null?'gray':'')}</div>
    <p>${s.scored} of ${s.n} trips scored · ${s.events} recorded driving events</p>
    ${data.members.filter(u=>!filter||filter===u.id).map(u=>{
      const v=summarize(list.filter(d=>d.uid===u.id));
      return v.n?`<div class="item row"><div class="flex"><b>${esc(u.name)}</b><small>${v.scored} of ${v.n} scored</small></div><b>${v.score===null?'—':v.score+' / 100'}</b></div>`:'';
    }).join('')}${explain}</section>`;
 }
 function comparison(){
   return `<section class="panel" id="comparison"><div class="line"><h2>Compare periods</h2><div class="actions">
     ${['day','week','month'].map((m,i)=>`<button data-compare="${m}">${['Daily','Weekly','Monthly'][i]}</button>`).join('')}</div></div>
     <p>Calendar totals for ${filter?esc(member(filter)?.name):'everyone'} across retained history. Weeks start Monday. Passenger trips excluded.</p>
     <div id="buckets" aria-live="polite"></div></section>`;
 }
 function init(){
   const box=root.querySelector('#comparison');if(!box)return;
   const area=box.querySelector('#buckets');
   let request=0;
   async function show(m){
     mode=m;const id=++request;
     const rows=periods(m,Math.floor(Date.now()/1000)+1,data.settings.days);
     for(const b of box.querySelectorAll('button')){
       b.classList.toggle('selected',b.dataset.compare===m);
       b.setAttribute('aria-pressed',String(b.dataset.compare===m));
     }
     area.textContent='Reading trip totals…';
     try{
       const result=await api({type:'compare',uid:filter,rows:rows.map(({from,to})=>({from,to}))});
       if(!box.isConnected||id!==request)return;
       const totals=result;
       const max=Math.max(1,...totals.map(s=>s.metres));
       area.innerHTML=rows.map((r,i)=>{
         const v=totals[i];
         const label=new Date(r.start*1000).toLocaleDateString([],{month:'short',...(m==='month'?{year:'numeric'}:{day:'numeric'})});
         return `<div class="item"><div class="line"><b>${label}${r.partial?' · partial':''}</b><span>${v.n?dist(v.metres)+' '+unit()+' · '+dur(v.seconds):'No trips'}</span></div>
           <div class="bar"><i style="width:${100*v.metres/max}%"></i></div>
           <small>${v.n} trips · ${v.events} events · ${v.score===null?'No score':v.score+'/100 · '+v.scored+' scored'}</small></div>`;
       }).join('')+(rows.length===1?'<p>Keep more history to compare older periods.</p>':'');
     }catch(e){if(id===request)area.textContent='Could not load comparison. '+e.message}
   }
   box.onclick=e=>{const m=e.target.dataset.compare;if(m)show(m)};
   show(mode);
 }
 function review(d){
   const a=assess(d);
   return `<section class="panel"><div class="line"><h2>Driving score</h2>${badge(d)}</div>
    <p>${a.reason||'Score based on recorded speed, braking and acceleration.'}</p>
    <p>${d.paired} usable speed pairs · ${d.sparse} sparse segments · ${a.density===null?'Legacy GPS estimate':Math.round(a.density*100)+'% time coverage'}</p>
    <small>Trip thresholds · ${speed(d.limit)} ${speedUnit()} · Braking ${esc(d.brake??2.7)} m/s² · Acceleration ${esc(d.accel??2.7)} m/s²</small>${explain}</section>`;
 }
 const colors=['#06745e','#d88610','#cb3936','#737f8b'];
 function segment(a,b){
   if(b.t-a.t>30||b.s==null||b.acc>25)return colors[3];
   return colors[b.s>=trip.limit?2:b.s>=trip.limit*.8?1:0];
 }
 function player(){
   if(!route.length)return empty('No retained GPS points for playback.');
   return `<section class="panel replay"><div class="line"><h2>Trip replay</h2><span id="playTime"></span></div>
    <input id="scrub" type="range" step="0.1" min="${route[0].t}" max="${route.at(-1).t}" value="${route[0].t}" aria-label="Trip time">
    <div class="line"><div class="actions"><button id="play" type="button">Play</button>
    <select id="rate" aria-label="Playback speed">${[1,5,15,30,60,120].map(n=>option(n,n+'×',15)).join('')}</select></div><b id="reading"></b></div>
    <p id="roadReading"></p>
    <div class="bands">${['Below 80%','80–99%','At or above','Unknown'].map((v,i)=>`<span><i style="background:${colors[i]}"></i>${v}</span>`).join('')}</div>
    <small>Colors compare reported speed to the trip threshold of ${speed(trip.limit)} ${speedUnit()}. The marker moves between fixes up to 30 seconds apart. Speed reflects the last reading. Select an event to locate it.</small></section>`;
 }
 function timeline(d){
   return d.events.map((e,i)=>`<button class="item row event" type="button" data-event="${i}">
    <span class="number">${i+1}</span><span class="flex"><b>${esc(kinds[e.kind])}</b><small>${clock(e.t)}</small></span>
    ${chip(e.kind==='speed'?speed(e.value)+' '+speedUnit():e.kind==='screen'?'Wake':e.value.toFixed(1)+' m/s²','alert')}</button>`).join('')||empty('No events recorded.');
 }
 function attach(canvas,refresh,focus){
   const el=id=>root.querySelector('#'+id),slider=el('scrub');
   if(!slider)return null;
   const play=el('play'),rate=el('rate'),start=+slider.min,end=+slider.max;
   let t=start,playing=false,last,frame,cursor,chosen=-1,roads=new Map();
   const markers=trip.events.map(e=>locate(route,e.t));
   function seek(time){
     t=Math.min(end,Math.max(start,time));slider.value=t;
     cursor=locate(route,t);
     el('playTime').textContent=new Date(Math.floor(t)*1000).toLocaleTimeString();
     const fix=cursor&&route[cursor.index],m=cursor&&roads.get(cursor.index);
     el('reading').textContent=!fix?'GPS gap':fix.s==null||fix.acc>25?'No speed':speed(fix.s)+' '+speedUnit();
     el('roadReading').textContent=!fix?'No position in this gap':!m?'Road limit unavailable':
       m.name+' · '+(m.limit?'Mapped '+speed(m.limit/3.6)+' '+speedUnit()+
         (fix.s!=null&&fix.s*3.6>m.limit?' · above mapped limit':''):'Limit unavailable');
     refresh();
   }
   function pause(){playing=false;cancelAnimationFrame(frame);play.textContent='Play'}
   function step(now){
     if(!canvas.isConnected||!playing||document.hidden){pause();return}
     if(now-last>=40){
       seek(t+(now-last)*Number(rate.value)/1000);last=now;
       if(t>=end){pause();return}
     }
     frame=requestAnimationFrame(step);
   }
   function clearSelection(){
     chosen=-1;
     for(const b of root.querySelectorAll('[data-event]'))b.classList.remove('selected');
   }
   play.onclick=()=>{
     if(playing){pause();return}
     if(chosen>=0)zoomMap('fit');clearSelection();if(t>=end)seek(start);
     playing=true;play.textContent='Pause';last=performance.now();frame=requestAnimationFrame(step);
   };
   slider.oninput=()=>{pause();clearSelection();seek(+slider.value)};
   for(const b of root.querySelectorAll('[data-event]'))b.onclick=()=>{
     pause();clearSelection();chosen=Number(b.dataset.event);b.classList.add('selected');
     const p=markers[chosen];
     if(!p){toast('No GPS fix for this event.');return}
     seek(trip.events[chosen].t);focus(p);
     if(p.between)toast('Estimated location between GPS readings.');
   };
   seek(start);
   return {
     setRoads(groups){
       for(const g of groups)for(const m of g.items)roads.set(m.i,m);
       seek(t);
     },
     draw(pos,circle,label){
       markers.forEach((m,i)=>{
         if(!m||i===chosen)return;
         const [x,y]=pos(m);circle(x,y,4,'#a5441b','white',1);label(x,y-16,String(i+1),'white','#a5441b');
       });
       if(cursor)circle(...pos(cursor),8,'#2748af','white',3);
       const m=markers[chosen];
       if(m){const [x,y]=pos(m);circle(x,y,7,'#b94210','white',2);
         label(x,y-24,(chosen+1)+' · '+kinds[trip.events[chosen].kind],'white','#983410')}
     }
   };
 }
 return {badge,scores,comparison,init,review,player,timeline,segment,attach};
})();
