import { db, denied, json, serve, uuid } from "../_shared/v10-events.ts";

serve(async ({code, source_credential, transfer_ticket}) => {
  if (source_credential !== undefined || transfer_ticket !== undefined) {
    if (!((typeof source_credential === 'string' && uuid.test(source_credential) && transfer_ticket === undefined) ||
        (typeof transfer_ticket === 'string' && uuid.test(transfer_ticket) && source_credential === undefined))) {
      return json({ valid:false, error:'Transfert invalide.' }, 400);
    }
    const {data,error} = await db.rpc('v10_event_guest_transfer', {
      source_credential:source_credential ?? null, transfer_ticket:transfer_ticket ?? null
    });
    if (error) throw error;
    return data?.valid ? json(data) : denied(data);
  }
  if (typeof code !== "string" || !/^[A-Z0-9]{6}$/.test(code)) {
    return json({ valid:false, error:"Saisissez exactement six caractères." }, 400);
  }
  const {data,error} = await db.rpc("v10_event_guest_access", { candidate:code });
  if (error) throw error;
  return data?.valid ? json(data) : denied(data);
});
