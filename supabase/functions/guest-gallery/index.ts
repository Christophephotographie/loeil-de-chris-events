import { db, denied, headers, json, serve, uuid } from "../_shared/v10-events.ts";

serve(async ({guest_token, photo_id=null, page=0, verify_only=false}) => {
  if (typeof guest_token !== "string" || !uuid.test(guest_token) ||
      (photo_id !== null && (typeof photo_id !== "string" || !uuid.test(photo_id))) ||
      typeof verify_only !== "boolean" ||
      typeof page !== "number" || !Number.isInteger(page) || page<0 || page>10000) {
    return json({ valid:false, error:"Requête invalide" }, 400);
  }
  const check = () => db.rpc("v10_event_guest_gallery", { credential:guest_token, photo:photo_id, page });
  const {data,error} = await check();
  if (error) throw error;
  if (!data?.valid) return denied(data);
  if (photo_id === null) {
    return json({ valid:true, event_id:data.event_id, event_name:data.event_name, access_expires_at:data.access_expires_at,
      photos:data.photos.slice(0,12).map(({id}:{id:string})=>({id})), has_more:data.photos.length>12 });
  }
  const path = data.photos[0]?.optimized_path;
  if (!path) return json({ error:"Photo indisponible." }, 404);
  if (verify_only) return json({valid:true});
  const {data:file,error:downloadError} = await db.storage.from("event-photos-optimized").download(path);
  if (downloadError || !file) return json({ error:"Photo indisponible." }, 404);
  const current = await check();
  if (current.error) throw current.error;
  if (!current.data?.valid) return denied(current.data);
  if (current.data.photos[0]?.optimized_path !== path) return json({ error:"Photo indisponible." }, 404);
  return new Response(file, { headers:{...headers,"Content-Type":"image/jpeg"} });
});
