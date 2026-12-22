// Supervisor's Core proxy. No family data or access token goes to external APIs.
import {now} from './family.mjs';
export async function appPath(token,request=fetch){
  try{
    const response=await request('http://supervisor/addons/self/info',{
      headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(!response.ok)return null;
    const {data}=await response.json();
    if(typeof data?.slug==='string'&&/^(local|[a-f0-9]{8})_kinway$/.test(data.slug))
      return '/app/'+data.slug;
  }catch{}
  return null;
}
export async function publishEvent(token,payload,request=fetch){
  const r=await request('http://supervisor/core/api/events/kinway_event',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(5000)
  });
  if(!r.ok)throw Error('Home Assistant rejected the event');
  await r.body?.cancel();
}
export function connect(family,token,Socket=WebSocket,lookup=appPath,post=publishEvent){
  let ws, seq, pending, eventId, connected=false, verified=0, lastPong=0, nextRefresh=0, retry, stopped=false;
  let path=null,discovering;
  function discover(){
    return discovering??=lookup(token).then(p=>{path=p}).catch(()=>{}).finally(()=>{discovering=null});
  }
  function payload(message,id){
    const url=path&&id?path+'/open/'+id:null;
    return {title:'Kinway',message,...(url?{data:{url,clickAction:url}}:{})};
  }
  let pushError=0,eventError=0;
  const ready=()=>connected&&verified>now()-95&&lastPong>now()-60;
  function request(type,args,done){
    if(ws.readyState!==1)return;
    const id=++seq;
    if(done) pending.set(id,done);
    ws.send(JSON.stringify({id,type,...args}));return id;
  }
  function refresh(){
    if(!path)void discover();
    nextRefresh=now()+45;
    request('config/auth/list',{},(result,ok)=>{
      if(!ok||!Array.isArray(result)){
        verified=0;console.warn('Cannot verify Home Assistant users. Access locked.');return;
      }
      family.setUsers(result);verified=now();
    });
  }
  function load(){
    eventId=request('subscribe_events',{event_type:'state_changed'},(_,ok)=>{
      if(!ok)ws.close();
    });
    refresh();
    request('get_services',{},(r,ok)=>{
      if(ok)family.catalog.mobile=Object.keys(r.notify||{}).filter(k=>/^mobile_app_[a-z0-9_]+$/.test(k)).sort();
    });
    request('get_states',{},(states,ok)=>{
      if(!ok){ws.close();return}
      const entityIds=prefix=>states.map(s=>s.entity_id).filter(k=>k.startsWith(prefix)).sort();
      Object.assign(family.catalog,{trackers:entityIds('device_tracker.'),sensors:entityIds('sensor.'),
        screens:entityIds('binary_sensor.'),zones:states.filter(s=>s.entity_id.startsWith('zone.'))
        .map(s=>({id:s.entity_id,name:s.attributes.friendly_name||s.entity_id,
          lat:s.attributes.latitude,lon:s.attributes.longitude,radius:s.attributes.radius}))
        .filter(z=>[z.lat,z.lon,z.radius].every(Number.isFinite)&&z.radius>0)});
      for(const s of states)family.state(s);
      connected=true;
    });
  }
  function start(){
    if(stopped)return;
    connected=false; verified=0; seq=0;pending=new Map();
    lastPong=now();
    const socket=ws=new Socket('ws://supervisor/core/websocket');
    socket.onmessage=({data})=>{
      if(socket!==ws)return;
      try{
        const m=JSON.parse(data);
        if(m.type==='auth_required')socket.send(JSON.stringify({type:'auth',access_token:token}));
        if(m.type==='auth_ok')load();
        if(m.type==='auth_invalid')socket.close();
        if(m.type==='pong')lastPong=now();
        if(m.type==='result'){const cb=pending.get(m.id);pending.delete(m.id);cb?.(m.result,m.success)}
        if(m.type==='event'&&m.id===eventId&&ready()){
          const s=m.event.data.new_state;
          if(s)family.state(s);
        }
      }catch{console.warn('Core event failed. Reconnecting.');socket.close()}
    };
    socket.onerror=()=>socket.close();
    socket.onclose=()=>{
      if(socket!==ws)return;
      connected=false;
      if(!stopped)retry=setTimeout(start,5000);
    };
  }
  async function testEvent(uid){
    const p=family.cfg.people[uid];
    if(!ready()||stopped||!p?.events||!p.alias||!family.sharing(uid))return false;
    try{await post(token,{kind:'test',member:p.alias});return true}
    catch{eventError=now();return false}
  }
  family.publish=payload=>{
    // Skip initial state sync and reconnect snapshots. Never replay events.
    if(!ready()||stopped)return;
    post(token,payload).catch(()=>{eventError=now()});
  };
  async function testPhone(uid,target){
    if(!path)await discover();
    const p=family.cfg.people[uid];
    if(!ready()||!p?.notify||target!==p.notify||!family.catalog.mobile.includes(target))return false;
    return new Promise(resolve=>{
      const timeout=setTimeout(()=>resolve(false),7000);
      const id=family.alertLink(uid,uid,'test',now());
      request('call_service',{domain:'notify',service:p.notify,service_data:payload(
        path?'Test received. Tap to review your notification settings.':'Test received. Kinway is waiting for its app address.',id)},
        (_,ok)=>{clearTimeout(timeout);resolve(ok)});
    });
  }
  family.send=async(target,kind,text,id)=>{
    const locate=kind==='locate';
    if(!locate&&!path)await discover();
    if(!ready()||stopped||!family.catalog.mobile.includes(target)){pushError=now();return}
    const service_data=locate?{message:'request_location_update'}:payload(text,id);
    request('call_service',{domain:'notify',service:target,service_data},(_,ok)=>{
      if(!ok)pushError=now();
    });
  };
  const timer=setInterval(()=>{
    if(now()-lastPong>55){ws.close();return}
    if(connected){
      request('ping',{});
      if(nextRefresh<=now())refresh();
    }
  },15000);
  start();
  return {ready,testEvent,testPhone,eventWarning:()=>eventError>now()-3600,appPath:()=>path,warning:()=>pushError>now()-3600,stop(){stopped=true;clearTimeout(retry);clearInterval(timer);ws.close()}};
}
