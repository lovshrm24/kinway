import test from 'node:test';
import assert from 'node:assert/strict';
import {appPath} from '../home.mjs';

const self=slug=>async(url,options)=>{
  assert.equal(url,'http://supervisor/addons/self/info');
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer fake');
  return Response.json({data:{slug}});
};
test('Dashboard targets the installed repository or local app ID',async()=>{
  for(const id of ['a012bcde_kinway','local_kinway']){
    assert.equal(await appPath('fake',self(id)),'/app/'+id);
  }
});
test('No stale navigation link for missing or unrelated installation IDs',async()=>{
  for(const id of ['kinway','../other','abcd1234_other',undefined]){
    assert.equal(await appPath('fake',self(id)),null);
  }
  assert.equal(await appPath('fake',async()=>{throw Error('offline')}),null);
});
