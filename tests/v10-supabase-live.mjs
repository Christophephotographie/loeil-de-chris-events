import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const origin = new URL(process.env.API_URL);
const { ANON_KEY: publicKey, SERVICE_ROLE_KEY: adminKey, V10_INGRESS_KEY: ingressKey, V10_DB_CONTAINER: container } = process.env;
assert.equal(origin.origin, 'http://127.0.0.1:54321');
assert.match(container, /^supabase_db_loeil-v10-recipe-[0-9]+$/);
assert.ok(publicKey && adminKey && ingressKey);
const sql = statement => execFileSync('docker', ['exec', container, 'psql', '-XqAt', '-U', 'postgres',
  '-v', 'ON_ERROR_STOP=1', '-c', statement], { encoding: 'utf8' }).trim();

async function request(path, options = {}) {
  const { method = 'GET', body, token = publicKey, headers = {}, status = 200 } = options;
  const bytes = Buffer.isBuffer(body);
  const response = await fetch(new URL(path, origin), {
    method,
    headers: { apikey: publicKey, Authorization: 'Bearer '+token,
      ...(body !== undefined ? {'Content-Type': bytes ? 'image/jpeg' : 'application/json'} : {}), ...headers },
    body: body === undefined || bytes ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!(Array.isArray(status) ? status : [status]).includes(response.status)) {
    const error = await response.json().catch(() => ({}));
    assert.fail(method+' '+path.split('?')[0]+': HTTP '+response.status+' (attendu '+status+') '+(error.message || error.error || ''));
  }
  return response;
}

const edge = (name, body, options = {}) => request('/functions/v1/'+name, {method:'POST',body,...options});
const rest = (path, options) => request('/rest/v1/'+path, options);
const object = (path, options) => request('/storage/v1/object/'+path, options);
const gallery = (ticket, photo, status=200) => edge('guest-gallery', {guest_token:ticket, ...photo}, {status});
const account = async photographer => {
  const email = randomUUID()+'@example.com';
  const password = randomUUID()+'Az2!';
  const user = await request('/auth/v1/admin/users', {
    method:'POST',token:adminKey,body:{email,password,email_confirm:true,
      app_metadata:{spontaneous_photographer:photographer}},status:[200,201]
  }).then(r=>r.json());
  const login = await request('/auth/v1/token?grant_type=password', {method:'POST',body:{email,password}}).then(r=>r.json());
  assert.equal(login.user.id,user.id);
  return {id:user.id,token:login.access_token};
};

const legacyOwner = await account(true);
const personalCode = '039581';
sql(`insert into spontaneous_private.photographer_pin(photographer_id,pin_hash)
values ('${legacyOwner.id}',extensions.crypt('${personalCode}',extensions.gen_salt('bf',4)));`);
// Start the Edge worker before sending concurrent attempts. Invalid shapes leave the counter untouched.
await edge('photographer-pin',{action:'login',pin:''},{status:400});
const wrong = await Promise.all(Array.from({length:8},()=>edge('photographer-pin',
  {action:'login',pin:'000000'},{status:[403,429]})));
assert.equal(wrong.filter(response=>response.status===403).length,4);
assert.equal(wrong.filter(response=>response.status===429).length,4);
await edge('photographer-pin',{action:'login',pin:personalCode},{status:429});
sql("update spontaneous_private.photographer_pin set window_ends=now()-interval '1 second';");
const login = await edge('photographer-pin',{action:'login',pin:personalCode}).then(response=>response.json());
assert.equal(login.user_id,legacyOwner.id);
assert.equal(login.expires_in,900);
assert.deepEqual(Object.keys(login).sort(),['expires_in','token','user_id']);
const owner = {id:login.user_id,token:login.token};
const other = await account(true);
const visitor = await account(false);
const event = randomUUID();
const photo = randomUUID();
const original = 'event-photos/uploads/'+owner.id+'/events/'+event+'/'+photo+'.jpg';
const optimized = 'event-photos-optimized/'+owner.id+'/'+event+'/'+photo+'.jpg';
// Valid black 1x1 JPEG. It contains no personal data.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD+f+iiigD/2Q==','base64');
await rest('events', {method:'POST',token:owner.token,status:201,body:{
  id:event,photographer_id:owner.id,city:'Recette',name:'Recette automatisée V10',
  event_date:new Date().toISOString().slice(0,10),event_number:1,publication_mode:'manual',
  status:'active',started_at:new Date().toISOString()
}});
const code = await rest('rpc/v10_event_code', {method:'POST',token:owner.token,body:{target:event}}).then(r=>r.json());
assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/);
const {guest_token:ticket} = await edge('guest-access',{code}).then(r=>r.json());
assert.deepEqual((await gallery(ticket).then(r=>r.json())).photos,[]);
await object(original,{method:'POST',token:owner.token,body:jpeg,status:[200,201]});
await object(optimized,{method:'POST',token:owner.token,body:jpeg,status:[200,201]});
const mine = await object('authenticated/'+original,{token:owner.token});
assert.deepEqual(Buffer.from(await mine.arrayBuffer()),jpeg);
await object('authenticated/'+original,{status:[400,401,403,404]});
await object('authenticated/'+original,{token:other.token,status:[400,401,403,404]});
await object('sign/'+original,{method:'POST',token:owner.token,body:{expiresIn:60},status:[400,401,403,404]});
const signedBatch=await object('sign/event-photos',{method:'POST',token:owner.token,
  body:{expiresIn:60,paths:[original.slice('event-photos/'.length)]},status:[200,400,401,403,404]});
if(signedBatch.ok) assert.ok((await signedBatch.json()).every(item=>!item.signedURL));
await rest('photos',{method:'POST',token:owner.token,status:201,body:{
  id:photo,event_id:event,storage_path:original.slice('event-photos/'.length),
  optimized_path:optimized.slice('event-photos-optimized/'.length),status:'pending'
}});
await gallery(ticket,{photo_id:photo},404);
const patchPhoto = body => rest('photos?id=eq.'+photo,{method:'PATCH',token:owner.token,
  headers:{Prefer:'return=representation'},body}).then(r=>r.json());
await object(optimized,{method:'PUT',token:owner.token,body:jpeg,status:[200,201]});
await object(original,{method:'PUT',token:owner.token,body:jpeg,status:[400,403,404]});
const published = (await patchPhoto({status:'published',published_at:new Date().toISOString(),published_version:'enhanced'}))[0];
assert.equal(published.status,'published');
assert.equal(published.published_version,'enhanced');
await object(optimized,{method:'PUT',token:owner.token,body:jpeg,status:[400,403,404]});
assert.deepEqual((await gallery(ticket).then(r=>r.json())).photos,[{id:photo}]);
const download = await gallery(ticket,{photo_id:photo});
assert.equal(download.headers.get('cache-control'),'private, no-store');
assert.deepEqual(Buffer.from(await download.arrayBuffer()),jpeg);
const diffusion = (pause, token=owner.token, status=200) =>
  rest('rpc/v10_set_diffusion',{method:'POST',token,status,body:{pause}});
await diffusion(true,publicKey,[401,403]);
await diffusion(true,visitor.token,403);
await diffusion(true,legacyOwner.token,403);
assert.equal(await diffusion(true).then(r=>r.json()),true);
assert.equal(await rest('rpc/v10_diffusion_state',{method:'POST',body:{}}).then(r=>r.json()),true);
await edge('guest-access',{code},{status:423});
await gallery(ticket,{},423);
await gallery(ticket,{photo_id:photo},423);
await object('public/'+optimized,{status:[400,401,403,404]});
await object('authenticated/'+optimized,{status:[400,401,403,404]});
await object('authenticated/'+original,{token:owner.token});
assert.equal((await patchPhoto({status:'withdrawn'}))[0].status,'withdrawn');
const closed = await rest('events?id=eq.'+event,{method:'PATCH',token:owner.token,
  headers:{Prefer:'return=representation'},body:{status:'finished'}}).then(r=>r.json());
assert.equal(Date.parse(closed[0].access_expires_at)-Date.parse(closed[0].finished_at),168*3600000);
await edge('guest-access',{code},{status:423});
await gallery(ticket,{photo_id:photo},423);
assert.equal(await diffusion(false).then(r=>r.json()),false);
await gallery(ticket,{photo_id:photo},404);
console.log('STOP : ancien ticket, événement actif puis terminé, stockage privé, accès photographe et retrait après reprise.');
sql(`alter table public.events disable trigger v10_event_closure;
update public.events set finished_at=now()-interval '169 hours', access_expires_at=now()-interval '1 hour'
where id='${event}'; alter table public.events enable trigger v10_event_closure;`);
await edge('guest-access',{code},{status:410});
await gallery(ticket,{photo_id:photo},410);
await object('authenticated/'+original,{token:owner.token});

await edge('spontaneous-access',{action:'photographer'},{token:visitor.token,status:403});
const {pin} = await edge('spontaneous-access',{action:'photographer'},{token:owner.token}).then(r=>r.json());
assert.match(pin,/^[A-HJ-NP-Z2-9]{4}$/);
const timestamp = String(Math.floor(Date.now()/1000));
const fingerprint = createHmac('sha256',ingressKey).update('visitor-v1:192.0.2.90').digest('hex');
const signature = createHmac('sha256',ingressKey).update('ingress-v1:'+timestamp+':'+fingerprint).digest('hex');
const verified = await edge('spontaneous-access',{action:'verify',pin},{headers:{
  'X-Spontaneous-Timestamp':timestamp, 'X-Spontaneous-Visitor':fingerprint, 'X-Spontaneous-Signature':signature
}}).then(r=>r.json());
assert.ok(verified.valid_for_ms > 0);
await diffusion(true);
await edge('spontaneous-access',{action:'verify',pin},{status:423,headers:{
  'X-Spontaneous-Timestamp':timestamp, 'X-Spontaneous-Visitor':fingerprint, 'X-Spontaneous-Signature':signature
}});
await diffusion(false);
const spontaneous = await Promise.all([0, 25].map(async age => {
  const id = randomUUID();
  const originalPath = owner.id+'/'+id;
  const derivativePath = originalPath+'.jpg';
  const row = 'spontaneous_photos?id=eq.'+id;
  const imported = await rest('spontaneous_photos',{method:'POST',token:owner.token,status:201,
    headers:{Prefer:'return=representation'},body:{
      id,photographer_id:owner.id,filename:'synthetic.jpg',
      ...(age ? {taken_at:new Date(Date.now()-age*3600000).toISOString()} : {})
    }}).then(r=>r.json());
  if (!age) assert.equal(imported[0].taken_at,imported[0].created_at);
  const setStatus = (next,status=200,extra={}) => rest(row,{method:'PATCH',token:owner.token,status,
    headers:{Prefer:'return=representation'},body:{status:next,...extra}});
  await setStatus('draft',400);
  await object('spontaneous-originals/'+originalPath,{method:'POST',token:owner.token,body:jpeg,status:[200,201]});
  await object('spontaneous-downloads/'+derivativePath,{method:'POST',token:owner.token,body:jpeg,status:[200,201]});
  assert.equal((await setStatus('draft').then(r=>r.json()))[0].status,'draft');
  if (age < 24) {
    await object('spontaneous-downloads/'+derivativePath,{method:'PUT',token:owner.token,body:jpeg,status:[200,201]});
    await object('spontaneous-originals/'+originalPath,{method:'PUT',token:owner.token,body:jpeg,status:[400,403,404]});
    const published=(await setStatus('published',200,{published_version:'enhanced'}).then(r=>r.json()))[0];
    assert.equal(published.status,'published');
    assert.equal(published.published_version,'enhanced');
    await object('spontaneous-downloads/'+derivativePath,{method:'PUT',token:owner.token,body:jpeg,status:[400,403,404]});
    assert.equal((await setStatus('withdrawn').then(r=>r.json()))[0].status,'withdrawn');
    await setStatus('published',400);
    assert.equal((await setStatus('draft').then(r=>r.json()))[0].status,'draft');
  } else {
    await setStatus('published',400);
  }
  await object('authenticated/spontaneous-downloads/'+derivativePath,{token:other.token,status:[400,401,403,404]});
  await setStatus('deleting');
  const removeRow = () => rest(row,{method:'DELETE',token:owner.token,headers:{Prefer:'return=representation'}})
    .then(r=>r.json());
  assert.deepEqual(await removeRow(),[]);
  for (const [bucket, key] of [['spontaneous-originals',originalPath],['spontaneous-downloads',derivativePath]]) {
    await object(bucket,{method:'DELETE',token:owner.token,body:{prefixes:[key]}});
    await object('authenticated/'+bucket+'/'+key,{token:owner.token,status:[400,401,403,404]});
  }
  assert.equal((await removeRow())[0].id,id);
  return id;
}));
assert.equal(spontaneous.length,2);
console.log('Photos spontanées : import complet requis, accès privé, seuil de 24 h et suppression des deux objets avant la ligne.');
await rest('rpc/v10_event_code',{method:'POST',token:legacyOwner.token,body:{target:event},status:403});
await edge('spontaneous-access',{action:'photographer'},{token:legacyOwner.token,status:401});
await diffusion(true);
await edge('photographer-pin',{action:'logout',token:owner.token},{status:204});
await diffusion(false,owner.token,403);
assert.deepEqual(await rest('events?id=eq.'+event,{token:owner.token}).then(r=>r.json()),[]);
await edge('spontaneous-access',{action:'photographer'},{token:owner.token,status:401});
await object('authenticated/'+original,{token:owner.token,status:[400,401,403,404]});
const reopened = await edge('photographer-pin',{action:'login',pin:personalCode}).then(response=>response.json());
assert.notEqual(reopened.token,owner.token);
assert.equal(await rest('rpc/v10_diffusion_state',{method:'POST',body:{}}).then(r=>r.json()),true);
await diffusion(false,reopened.token);
sql("update spontaneous_private.photographer_sessions set expires_at=now()-interval '1 second';");
assert.deepEqual(await rest('events?id=eq.'+event,{token:reopened.token}).then(r=>r.json()),[]);
console.log('Code personnel : tentatives concurrentes, blocage, sortie serveur, nouvelle session et expiration.');
console.log('Supabase local réel : Auth, Storage, PostgreSQL, Edge, cloisonnement, publication, téléchargement, expiration et code du jour.');
