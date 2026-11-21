import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';

const container = process.env.V10_TEST_CONTAINER;
assert.match(container ?? '', /^loeil-v10-recipe-[0-9]+$/);
const sql = (expression) => JSON.parse(execFileSync('docker', ['exec',container,'psql','-XqAt','-U','postgres','-d','fresh','-v','ON_ERROR_STOP=1','-c', expression],{encoding:'utf8'}));
const literal = (value) => value===null ? 'null' : "'" + value.replaceAll("'","''") + "'";
const key = 'isolation-test-fixture-key-for-signatures';
const server = 'https://isolated.invalid';
let handler;
const calls = [];
const photographerToken = 'test.'+Buffer.from(JSON.stringify({session_id:'fixture'})).toString('base64url')+'.test';
const db = {
  auth:{getUser:async token=>({data:{user:token===photographerToken?{id:'owner',app_metadata:{spontaneous_photographer:true}}:token==='visitor'?{app_metadata:{}}:null}})},
  rpc:async (name,args)=>{
    if(name==='v10_manage_photographer_session') {
      return {data:args.action==='check'&&args.session_id==='fixture'&&args.owner_id==='owner'};
    }
    if(name==='purge_spontaneous_visitor_limits') {
      return {data:sql('select purge_spontaneous_visitor_limits()')};
    }
    assert.equal(name, 'spontaneous_daily_access');
    const {candidate,visitor_key}=args;
    calls.push(visitor_key);
    return {data:sql('select spontaneous_daily_access('+literal(candidate)+','+literal(visitor_key)+')')};
  }
};
vm.runInNewContext(stripTypeScriptTypes(readFileSync('supabase/functions/spontaneous-access/index.ts','utf8')).replace(/^import .*;$/m,''), {
  atob,Response,Headers,TextDecoder,TextEncoder,Uint8Array,crypto,createClient:()=>db,
  Deno:{env:{get:()=>key},serve(fn){handler=fn;}},
});
const make = (url,body,headers={})=>new Request(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
let forwarded;
let upstreamRedirect = false;
globalThis.fetch = async (url, options) => {
  assert.equal(options.redirect, 'manual');
  forwarded=options.headers;
  if (upstreamRedirect) return Response.redirect('https://other.invalid/', 307);
  return handler(new Request(url,{...options,duplex:'half'}));
};
const src = readFileSync('ingress/spontaneous-access-worker.js','utf8');
const worker = (await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))).default;
const env = {SUPABASE_URL:server,SPONTANEOUS_INGRESS_KEY:key,GATEWAY_HOST:'worker.invalid'};
const edge = (body,headers)=>handler(make(server,body,headers));
const verify = (pin,ip,headers={})=>worker.fetch(make('https://worker.invalid/spontaneous-access',{action:'verify',pin},{'CF-Connecting-IP':ip,...headers}),env);

assert.equal((await edge({action:'photographer'})).status,401);
assert.equal((await edge({action:'photographer'},{Authorization:'Bearer visitor'})).status,403);
assert.equal((await edge({action:'verify',pin:'0000'},{'CF-Connecting-IP':'203.0.113.4'})).status,503);
assert.equal((await edge({action:'purge'})).status,403);
assert.equal((await verify('0000','203.0.113.4',{'CF-Worker':'outside.invalid'})).status,403);
assert.equal((await worker.fetch(make('https://other.invalid/spontaneous-access',{action:'verify',pin:'0000'}),env)).status,404);
assert.equal(calls.length,0);
const admin=await edge({action:'photographer'},{Authorization:'Bearer '+photographerToken});
assert.equal(admin.headers.get('Cache-Control'), 'no-store');
const {pin}=await admin.json();
assert.match(pin,/^[A-Z0-9]{4}$/);
const adminViaProxy = await worker.fetch(make('https://worker.invalid/spontaneous-access',
  {action:'photographer'}, {'CF-Connecting-IP':'203.0.113.8',Authorization:'Bearer '+photographerToken}),env);
assert.equal(adminViaProxy.status,401);
const wrong=pin==='0000'?'0001':'0000';
for(let i=0;i<5;i++){
  const response=await verify(wrong,'2001:db8:8::1',{'X-Forwarded-For':'192.0.2.'+i,Cookie:'session='+i});
  assert.equal(response.status,i===4?429:403);
  assert.ok(!Object.hasOwn(await response.json(),'pin'));
}
const fingerprint=calls.at(-1);
const blocked=await verify(pin,'2001:db8:8::9',{authorization:'Bearer new-session'});
assert.equal(blocked.status,429);
assert.equal(calls.at(-1),fingerprint);
assert.equal((await verify(pin,'2001:0db8:0008:0000:0000:0000:0000:0009')).status,429);
assert.equal(calls.at(-1),fingerprint);
const altered={...forwarded,'X-Spontaneous-Visitor':'f'.repeat(64)};
assert.equal((await edge({action:'verify',pin},altered)).status,503);
assert.equal((await edge({action:'verify',pin},{...forwarded,'X-Spontaneous-Timestamp':'1234567890'})).status,503);
assert.equal((await edge({action:'purge'},forwarded)).status,403);
assert.equal((await verify(pin,'2001:db8:::8')).status,503);
assert.equal((await verify(pin,'999.0.0.1')).status,503);
const valid=await verify(pin,'192.0.2.90');
assert.equal(valid.status,200);
assert.deepEqual(Object.keys(await valid.json()),['valid_for_ms']);
assert.notEqual(calls.at(-1),fingerprint);
assert.equal((await verify(pin,'::ffff:192.0.2.90')).status,200);
assert.equal(calls.at(-1),calls.at(-2));
const expired = 'e'.repeat(64);
sql("with inserted as (insert into spontaneous_private.visitor_attempts(fingerprint, discard_at) values ('"+expired+"',now()-interval '1 minute') returning 1) select count(*) from inserted");
upstreamRedirect = true;
const redirected = await verify(pin,'192.0.2.90');
assert.equal(redirected.status,503);
assert.equal(redirected.headers.get('X-V10-Diagnostic'),'upstream');
assert.equal(redirected.headers.get('Location'),null);
await assert.rejects(worker.scheduled({},env));
upstreamRedirect = false;
await worker.scheduled({},env);
assert.equal(sql("select count(*) from spontaneous_private.visitor_attempts where fingerprint='"+expired+"'"),0);
assert.equal(sql("select count(*) from spontaneous_private.visitor_attempts where blocked_until > now()"),1);
console.log('Scheduled purge removed expired rows without a visitor request and retained the active block.');
console.log('Worker + Edge + PostgreSQL: A blocked across sessions and IPv6 rotation, B allowed, spoofed/direct/stale ingress rejected, PIN restricted.');
