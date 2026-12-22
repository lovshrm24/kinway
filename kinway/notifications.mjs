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
      members[u.id]=u.id===uid?{...blank(),topics:['timer']}:{topics:[...legacy],arrived:[...zones],departed:[...zones]};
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
const safe=s=>String(s).replace(/[<>\r\n]/g,' ').slice(0,64);
export function notificationText(detail,kind,name,info={},units='km'){
  const full=detail==='full',who=full?safe(name):'Someone';
  if(kind==='arrived'||kind==='departed'){
    const home=info.zone==='zone.home';
    const place=home?'home':full?safe(info.place):'a saved place';
    return who+(kind==='departed'?' left ':home?' arrived ':' arrived at ')+place+'.';
  }
  if(kind==='trip'&&full&&info.drive){
    const d=info.drive,mi=units==='mi',scale=mi?1.609344:1;
    const score=info.score==null?'No score':'Score '+info.score+'/100';
    return who+' finished a drive · '+(d.metres/1000/scale).toFixed(1)+(mi?' mi':' km')+
      ' · '+Math.max(1,Math.round((d.end-d.start)/60))+' min · Peak '+Math.round(d.peak*3.6/scale)+
      (mi?' mph':' km/h')+' · '+score;
  }
  const device=full?safe(name)+'’s phone':'A family member’s phone';
  const action={
    trip:'finished a drive.',start:'started a drive.',speed:'reached the high-speed threshold.',
    braking:'had a hard braking event.',acceleration:'had a rapid acceleration event.',
    help:'asked for help. Please contact them now.',timer:'missed a scheduled check-in.',
    check:info.check==='set'?'started a check-in timer.':info.check==='cancel'?'cancelled a check-in timer.':'checked in as safe.',
    message:'sent a family message.'
  };
  if(kind==='battery')return device+' has 15% battery or less.';
  if(kind==='battery_low')return device+' is below 10% battery.';
  if(kind==='stale')return device+' hasn’t reported a recent location.';
  return who+' '+action[kind];
}
