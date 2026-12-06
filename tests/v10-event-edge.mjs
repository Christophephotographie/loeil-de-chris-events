import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const photo = '31000000-0000-4000-8000-000000000001';
const guest_token = '41000000-0000-4000-8000-000000000001';
let checks=0, reads=0, expiresOnRead=false, expired=false;
const db = {
  rpc: async (name, input) => {
    checks++;
    if (name==='v10_event_guest_access') {
      assert.deepEqual(Object.entries(input),[['candidate','123456']]);
      return {data:expired?{expired:true}:{valid:true,guest_token,event:{event_name:'Fixture'}}};
    }
    assert.equal(name,'v10_event_guest_gallery');
    assert.equal(input.credential,guest_token);
    return {data:expired?{expired:true}:{valid:true,photos:[{id:photo,optimized_path:'private.jpg'}]}};
  },
  storage: {from: bucket => {
    assert.equal(bucket,'event-photos-optimized');
    return {download:async path=>{
      assert.equal(path,'private.jpg');
      reads++;
      if(expiresOnRead)expired=true;
      return {data:new Blob(['fixture'])};
    }};
  }}
};
function load(path) {
  let handler;
  const source=stripTypeScriptTypes(readFileSync('supabase/functions/_shared/v10-events.ts','utf8'))
    .replace(/^import .*;$/m,'').replace(/^export const db = createClient[\s\S]*?^\}\);\n/m,'')
    .replace(/^export /gm,'')+
    stripTypeScriptTypes(readFileSync('supabase/functions/'+path+'/index.ts','utf8')).replace(/^import .*;$/m,'');
  vm.runInNewContext(source,{db,Deno:{serve(fn){handler=fn;}},Response,TextDecoder,Uint8Array});
  return (method,body)=>handler(new Request('http://localhost/',{method,
    headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined}));
}
const access=load('guest-access'),gallery=load('guest-gallery');
assert.equal((await gallery('GET')).status,405);
assert.equal((await gallery('POST',{photo_id:photo})).status,400);
assert.equal(checks,0);
assert.equal((await access('POST',{code:'123456'})).status,200);
let response=await gallery('POST',{guest_token,page:0});
assert.deepEqual((await response.json()).photos,[{id:photo}]);
response=await gallery('POST',{guest_token,photo_id:photo});
assert.equal(response.headers.get('Cache-Control'),'private, no-store');
assert.equal(await response.text(),'fixture');
assert.equal(reads,1);
expiresOnRead=true;
response=await gallery('POST',{guest_token,photo_id:photo});
assert.equal(response.status,410);
assert.equal(reads,2);
assert.equal((await gallery('POST',{guest_token,photo_id:photo})).status,410);
assert.equal(reads,2);
assert.equal((await access('POST',{code:'123456'})).status,410);
console.log('Edge simulée : liste sans chemins, téléchargement non caché, refus direct et double contrôle à expiration OK');

await import("./v10-event-guest-gateway.mjs");
