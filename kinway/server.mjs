import {Family} from './family.mjs';
import {connect} from './home.mjs';
import {web} from './http.mjs';
import {MapManager} from './map-manager.mjs';

process.umask(0o077);
if(!process.env.SUPERVISOR_TOKEN)throw Error('Home Assistant API access required.');
const family=new Family('/data/kinway.sqlite');
family.prune();
const ha=connect(family,process.env.SUPERVISOR_TOKEN);
const maps=new MapManager('/data/maps','/config');
console.log('Offline map files available:',maps.current?.count||0);
const server=web(family,ha,null,maps,'/data/transfers');
server.listen(8099,'0.0.0.0',()=>console.log('Kinway listening for Supervisor ingress.'));
setInterval(()=>{if(ha.ready())family.tick()},10000);
setInterval(()=>family.prune(),3600000);
process.on('SIGTERM',async()=>{
  server.close();ha.stop();await maps.close();family.db.close();process.exit(0);
});
