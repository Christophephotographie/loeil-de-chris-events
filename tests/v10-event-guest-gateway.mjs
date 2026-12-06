import assert from 'node:assert/strict';
import { onRequest } from '../functions/event-guest.js';

const eventId='84297585-3936-42cb-baa8-cebc38461f47';
const credential='571abec1-1dc4-42b0-92c7-ac08055fed26';
const origin='https://loeil-de-chris-v10-test.pages.dev';
const photo='b14fb126-fb46-4ece-8410-eb25c07a7b80';
const ticket='43af686b-5965-4502-959f-9abf76ab616d';
const event={id:eventId,event_name:'Galerie de recette'};
let stopped=false,expired=false,withdrawn=false;
globalThis.fetch=async (url,{body})=>{
  assert.equal(new URL(url).hostname,'kfmznlbaahvmvncbdbco.supabase.co');
  const data=JSON.parse(body);
  if(stopped)return Response.json({error:'Diffusion temporairement suspendue'},{status:423});
  if(url.endsWith('/guest-access')){
    if(data.source_credential===credential)return Response.json({valid:true,ticket});
    assert.ok(data.code==='AB1234'||data.transfer_ticket===ticket);
    return Response.json({valid:true,guest_token:credential,event});
  }
  assert.equal(data.guest_token,credential);
  if(expired)return Response.json({error:'Expiré'},{status:410});
  if(data.photo_id){
    assert.equal(data.photo_id,photo);
    if(withdrawn)return Response.json({error:'Retirée'},{status:404});
    return data.verify_only?Response.json({valid:true}):new Response('jpeg');
  }
  return Response.json({valid:true,event_id:eventId,event_name:event.event_name,photos:[{id:photo}]});
};
const request=(body,cookie='',requestOrigin=origin)=>onRequest({request:new Request(origin+'/event-guest',{
  method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},
  body:JSON.stringify(body)
})});
const access=await request({action:'access',code:'AB1234'});
assert.deepEqual(await access.json(),{valid:true,event});
const setCookie=access.headers.get('Set-Cookie');
assert.match(setCookie,/^__Host-v10-event-.*Path=\/; Max-Age=34560000; Secure; HttpOnly; SameSite=Strict$/);
const cookie=setCookie.split(';')[0];
assert.equal((await request({action:'access',code:'AB1234'},'','https://other.invalid')).status,403);
assert.equal((await request({action:'gallery',eventId,guest_token:credential})).status,403);
assert.equal((await (await request({action:'list'},cookie)).json()).events[0].id,eventId);
assert.equal(await (await request({action:'gallery',eventId,photo_id:photo},cookie)).text(),'jpeg');
assert.deepEqual(await (await request({action:'transfer',eventId},cookie)).json(),{valid:true,ticket});
assert.deepEqual(await (await request({action:'restore',ticket})).json(),{valid:true,event});
stopped=true;
assert.equal((await request({action:'list'},cookie)).status,423);
assert.equal((await request({action:'gallery',eventId,photo_id:photo},cookie)).status,423);
assert.equal((await request({action:'restore',ticket})).status,423);
stopped=false;
withdrawn=true;
assert.equal((await request({action:'gallery',eventId,photo_id:photo,verify_only:true},cookie)).status,404);
expired=true;
assert.equal((await request({action:'gallery',eventId},cookie)).status,410);
const list=await request({action:'list'},cookie);
assert.deepEqual(await list.json(),{events:[]});
assert.match(list.headers.get('Set-Cookie'),/Max-Age=0/);
console.log('Passerelle invité : cookie durable, autorisation, transfert, STOP, retrait et expiration.');
