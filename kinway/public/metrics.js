'use strict';
// Shared by the report, CSV and Home Assistant event publisher. Scores are descriptive only.
globalThis.KinwayMetrics=(()=>{
 function assess(d){
   const seconds=d.end-d.start;
   const samples=d.segments||0, pairs=d.paired||0;
   const sparse=(d.sparse||0)/Math.max(1,samples);
   const coverage=pairs/Math.max(1,samples);
   const density=d.pairedSeconds==null?null:Math.min(1,d.pairedSeconds/Math.max(1,seconds));
   const quality=!samples||sparse>.15||coverage<.4||density!==null&&density<.4?'Low':
     sparse===0&&coverage>=.8&&(density===null||density>=.75)&&pairs>=10?'High':'Fair';
   let reason='';
   if(d.role==='passenger')reason='Passenger trip';
   else if(!samples||pairs<10||seconds<60||d.metres<500)reason='Need 60 seconds, 0.5 km and 10 usable speed pairs';
   else if(sparse>.05||coverage<.7||density!==null&&density<.7||density===null&&pairs*6<seconds*.7)
     reason='Insufficient GPS coverage';
   const counts={speed:0,braking:0,acceleration:0};
   for(const e of d.events)if(Object.hasOwn(counts,e.kind))counts[e.kind]++;
   const penalty=8*counts.speed+6*counts.braking+4*counts.acceleration;
   return {quality,reason,counts,score:reason?null:Math.max(0,100-penalty),density};
 }
 function summarize(list){
   let metres=0,seconds=0,events=0,weighted=0,scored=0,weight=0,n=0;
   for(const d of list){
     if(d.role==='passenger')continue;
     const a=assess(d);
     n++;metres+=d.metres;seconds+=d.end-d.start;
     events+=a.counts.speed+a.counts.braking+a.counts.acceleration;
     if(a.score!==null){scored++;weighted+=a.score*d.metres;weight+=d.metres}
   }
   return {metres,seconds,events,scored,n,score:weight?Math.round(weighted/weight):null};
 }
 // Browser-local calendar boundaries, including changes to UTC offset.
 function periods(mode,until,days){
   const end=new Date(until*1000),first=new Date(end);
   first.setHours(0,0,0,0);
   if(mode==='week')first.setDate(first.getDate()-(first.getDay()+6)%7);
   if(mode==='month')first.setDate(1);
   const rows=[],cutoff=until-days*86400;
   let to=until;
   for(let i=0;i<(mode==='day'?7:6)&&to>cutoff;i++){
     const start=+first/1000;
     rows.push({start,from:Math.max(start,cutoff),to,partial:start<cutoff||i===0});
     to=start;
     if(mode==='month')first.setMonth(first.getMonth()-1);
     else first.setDate(first.getDate()-(mode==='week'?7:1));
   }
   return rows;
 }
 // Seek in recorded time. Never animate an invented path across a long GPS gap.
 function locate(points,t){
   if(!points.length)return null;
   let l=0,h=points.length-1;
   while(l<h){const m=(l+h+1)>>1;if(points[m].t>t)h=m-1;else l=m}
   const a=points[l],b=points[l+1];
   if(t<a.t||!b&&t>a.t)return null;
   if(!b||a.t===t)return {...a,index:l};
   if(b.t-a.t>30)return null;
   const k=(t-a.t)/(b.t-a.t),lerp=key=>a[key]+k*(b[key]-a[key]);
   return {index:l,lat:lerp('lat'),lon:lerp('lon'),s:null,between:true};
 }
 return {assess,summarize,periods,locate};
})();
