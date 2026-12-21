// Push preferences belong to the recipient. The feed and automation bus stay independent.
const kinds=['trip','start','speed','braking','acceleration','battery','battery_low','stale','help','timer','check','message'];
const legacy=['trip','speed','battery','stale','help','timer','check','message'];
export const blank=()=>({topics:[],arrived:[],departed:[]});
export function validAlerts(a){
  if(a===undefined)return true;
  if(!a||!['private','activity','full'].includes(a.detail)||!a.members||
    typeof a.members!=='object'||Array.isArray(a.members))return false;
  const list=(items,allowed)=>Array.isArray(items)&&new Set(items).size===items.length&&items.every(allowed);
  const zone=id=>typeof id==='string'&&/^zone\.[a-z0-9_]+$/.test(id);
  return Object.keys(a).every(k=>['members','detail'].includes(k))&&
    Object.entries(a.members).every(([id,r])=>/^[a-f0-9]{32}$/.test(id)&&r&&
      Object.keys(r).every(k=>['topics','arrived','departed'].includes(k))&&
      list(r.topics,k=>kinds.includes(k))&&!(r.topics.includes('battery')&&r.topics.includes('battery_low'))&&
      list(r.arrived,zone)&&list(r.departed,zone));
}
export function choices(family,uid){
  const p=family.cfg.people[uid],saved=p?.alerts;
  const zones=family.zones.map(z=>z.id);
  const members={};
  for(const u of family.members()){
    const rule=saved?.members[u.id];
    if(rule){
      members[u.id]={topics:rule.topics,arrived:rule.arrived.filter(z=>zones.includes(z)),
        departed:rule.departed.filter(z=>zones.includes(z))};
    }else if(!saved&&p?.push){
      members[u.id]=u.id===uid?{...blank(),topics:['timer']}:{topics:legacy,arrived:zones,departed:zones};
    }else members[u.id]=blank();
  }
  return {detail:saved?.detail||'private',members};
}
export function permitted(p,recipient,source,kind,zone){
  if(!p?.notify||!p.push)return false;
  const place=kind==='arrived'||kind==='departed';
  if(!p.alerts)return recipient===source?kind==='timer':place||legacy.includes(kind);
  const rule=p.alerts.members[source];
  return !!rule&&(place?rule[kind].includes(zone):rule.topics.includes(kind));
}
const activity={arrived:'Arrival at a saved place',departed:'Departure from a saved place',
  start:'Drive started',trip:'Drive finished',speed:'High speed threshold reached',
  braking:'Hard braking recorded',acceleration:'Rapid acceleration recorded',
  battery:'Battery at 15% or lower',battery_low:'Battery below 10%',stale:'Location update overdue',
  help:'Help requested. Open Kinway now.',timer:'Check-in overdue',check:'Check-in or timer update',
  message:'New family message'};
const safe=s=>String(s).replace(/[<>\r\n]/g,' ').slice(0,64);
export function notificationText(detail,kind,name,info,units){
  if(detail==='activity')return activity[kind];
  if(detail!=='full')return undefined; // Existing generic notifications, including help and timer alerts.
  const prefix='Kinway · '+safe(name)+' · ';
  if(kind==='arrived'||kind==='departed')return prefix+(kind==='arrived'?'Arrived at ':'Left ')+safe(info.place);
  if(kind==='trip'&&info.drive){
    const d=info.drive,mi=units==='mi',scale=mi?1.609344:1;
    const score=info.score==null?'No score':'Score '+info.score+'/100';
    return prefix+'Drive finished · '+(d.metres/1000/scale).toFixed(1)+(mi?' mi':' km')+
      ' · '+Math.max(1,Math.round((d.end-d.start)/60))+' min · Peak '+Math.round(d.peak*3.6/scale)+
      (mi?' mph':' km/h')+' · '+score;
  }
  return prefix+activity[kind];
}
