import { createClient } from '@supabase/supabase-js';
import { refreshPrices } from '../../../../lib/prices.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Tâche planifiée Vercel (vercel.json) : met à jour les cours de tous les actifs. Protégée par CRON_SECRET.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY manquante' }, { status: 500 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false } });
  const { data, error } = await sb.from('assets').select('id,owner_id,name,isin,ticker,quantity').gt('quantity', 0);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(await refreshPrices(sb, data));
}
