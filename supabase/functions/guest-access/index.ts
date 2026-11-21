import { db, denied, json, serve } from "../_shared/v10-events.ts";

serve(async ({code}) => {
  if (typeof code !== "string" || !/^[A-Z0-9]{6}$/.test(code)) {
    return json({ valid:false, error:"Saisissez exactement six caractères." }, 400);
  }
  const {data,error} = await db.rpc("v10_event_guest_access", { candidate:code });
  if (error) throw error;
  return data?.valid ? json(data) : denied(data);
});
