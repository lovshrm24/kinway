// Coordinates in degrees, distances in metres, speed in m/s, time in epoch seconds.
export const gap = 300, parked = 150;
export function distance(a,b) {
  const r = Math.PI/180;
  const h = Math.sin((b.lat-a.lat)*r/2)**2 +
    Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1,h)));
}
export function fix(a,t) {
  const {latitude:lat,longitude:lon,gps_accuracy:acc,speed}=a;
  if (![lat,lon,acc,t].every(Number.isFinite) || Math.abs(lat)>90 ||
      Math.abs(lon)>180 || acc<=0 || acc>100 || (!lat && !lon)) return null;
  return {lat,lon,acc,t,s:Number.isFinite(speed)&&speed>=0&&speed<=75?speed:null};
}
export function hits(p,zones,previous=[]) {
  return zones.filter(z=>distance(p,z)<=z.radius+(previous.includes(z.id)?1:-1)*Math.min(p.acc,z.radius*.45))
    .sort((a,b)=>a.radius-b.radius).map(z=>z.id);
}
// Keep only the current candidate in memory. Completed trips are immutable except for role.
export function step(d,a,p,limit,finish,profile={}) {
  if (!a) return null;
  const dt=p.t-a.t, m=distance(a,p);
  if (dt>gap || (d?.stopping && p.t-d.end>=parked)) {
    if (d?.valid) finish(d);
    if(dt>gap) return null;
    d=null;
  }
  if(dt<=0 || m/dt>75) return d;
  const credible=m>Math.max(4,(p.acc+a.acc)*.55);
  const v=p.s ?? (credible?m/dt:0);
  const moving=credible && (v>=2.2 || m/dt>=4);
  const fast=credible && (v>=6.7 || m/dt>=6.7);
  if(!moving) {
    if(d) {
      d.stopping=true;
      if(p.t-d.end>=parked) { if(d.valid) finish(d); return null; }
    }
    return d;
  }
  if(!d && !fast) return null;
  if(!d) d={start:a.t,end:a.t,from:a.place,to:'',metres:0,peak:0,segments:0,
    fast:0,events:[],paired:0,sparse:0,valid:false,role:'unknown',high:false,limit,
    accel:profile.accel??2.7,brake:profile.brake??2.7,pairedSeconds:0};
  d.stopping=false;
  d.end=p.t; d.to=p.place; d.metres+=m; d.segments++;
  d.peak=Math.max(v,d.peak);
  if(fast) d.fast++;
  if(dt>30 || p.acc>40 || a.acc>40) d.sparse++;
  d.valid=d.fast>=2 && d.metres>=200 && d.end-d.start>=10;
  function mark(kind,value) {
    d.events.push({t:p.t,kind,value});
  }
  if(v>=d.limit && !d.high) mark('speed',v);
  d.high=v>=d.limit;
  if(dt>=1 && dt<=6 && p.s!=null && a.s!=null && Math.max(p.acc,a.acc)<=20) {
    d.paired++;
    if(d.pairedSeconds!=null)d.pairedSeconds+=dt;
    const g=(p.s-a.s)/dt;
    if(g>=(d.accel??2.7)) mark('acceleration',g);
    if(g<=-(d.brake??2.7)) mark('braking',g);
  }
  return d;
}
