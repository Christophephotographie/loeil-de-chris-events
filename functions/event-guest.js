const upstream = 'https://kfmznlbaahvmvncbdbco.supabase.co/functions/v1/';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const prefix = '__Host-v10-event-';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json = (body,status=200) => Response.json(body,{status,headers});
const invalid = () => json({error:'Accès indisponible. Vérifiez le code de l’événement.'},403);
const call = (path, body) => fetch(upstream+path,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  signal:AbortSignal.timeout(20000)
});
const cookie = (id,token,age) =>
  prefix+id+'='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';

async function remember(response){
  if(!response.ok)return response;
  const {event,guest_token:token}=await response.json();
  if(!uuid.test(event?.id)||!uuid.test(token))throw Error('Missing guest authorization');
  const result=json({valid:true,event});
  result.headers.append('Set-Cookie',cookie(event.id,token,86400*400));
  return result;
}

export async function onRequest({request}){
  if(request.method!=='POST')return json({error:'Méthode non autorisée.'},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return invalid();
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return invalid();
  try{
    const reader=request.body?.getReader();
    const buffer=new Uint8Array(512);
    let offset=0;
    while(reader){
      const {value,done}=await reader.read();
      if(done)break;
      if(offset+value.length>buffer.length){void reader.cancel();return invalid();}
      buffer.set(value,offset);offset+=value.length;
    }
    const {action,eventId,page=0,photo_id=null,verify_only=false,code,ticket}=JSON.parse(new TextDecoder().decode(buffer.subarray(0,offset)));
    const credentials=new Map();
    for(const entry of (request.headers.get('Cookie')||'').split(';')){
      const [key,value]=entry.trim().split('=');
      const id=key.slice(prefix.length);
      if(key.startsWith(prefix)&&uuid.test(id)&&uuid.test(value))credentials.set(id,value);
    }
    if(action==='access'){
      if(typeof code!=='string'||!/^[A-Z0-9]{6}$/.test(code))return invalid();
      return await remember(await call('guest-access',{code}));
    }
    if(action==='restore'){
      if(!uuid.test(ticket))return invalid();
      return await remember(await call('guest-access',{transfer_ticket:ticket}));
    }
    if(action==='list'){
      const records=await Promise.all([...credentials].slice(0,40).map(async ([id,guest_token])=>{
        const response=await call('guest-gallery',{guest_token,page:0});
        if(response.status===403||response.status===410)return {id,expired:true};
        if(!response.ok)return {status:response.status};
        const data=await response.json();
        if(data.event_id!==id)throw Error('Unexpected event');
        return {id,event_name:data.event_name,access_expires_at:data.access_expires_at};
      }));
      if(records.some(item=>item.status===423))return json({error:'Diffusion temporairement suspendue'},423);
      if(records.some(item=>item.status))return json({error:'Galeries temporairement indisponibles.'},503);
      const result=json({events:records.filter(item=>!item.expired)});
      for(const item of records){
        result.headers.append('Set-Cookie',item.expired?cookie(item.id,'',0):cookie(item.id,credentials.get(item.id),86400*400));
      }
      return result;
    }
    const guest_token=credentials.get(eventId);
    if(!guest_token)return invalid();
    if(action==='transfer')return await call('guest-access',{source_credential:guest_token});
    if(action==='gallery'){
      return await call('guest-gallery',{guest_token,page,photo_id,verify_only});
    }
    return invalid();
  }catch{return json({error:'Galerie temporairement indisponible.'},503);}
}
