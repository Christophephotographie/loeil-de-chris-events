import gateway from '../ingress/spontaneous-access-worker.js';

const host = 'loeil-de-chris-v10-test.pages.dev';
const supabaseUrl = 'https://kfmznlbaahvmvncbdbco.supabase.co';

export function onRequest({ request, env }) {
  return gateway.fetch(request, {
    GATEWAY_HOST: host,
    SUPABASE_URL: supabaseUrl,
    SPONTANEOUS_INGRESS_KEY: env.SPONTANEOUS_INGRESS_KEY
  });
}
