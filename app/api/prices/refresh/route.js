import { createClient } from '@supabase/supabase-js';
import { refreshPrices } from '../../../../lib/prices.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Actualisation à la demande (bouton Patrimoine) : agit avec les droits de l'utilisateur connecté (RLS), pas de clé service.
export async function POST(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return new Response('Unauthorized', { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const u = await sb.auth.getUser(token);
  if (u.error || !u.data.user) return new Response('Unauthorized', { status: 401 });
  const { data, error } = await sb.from('assets').select('id,owner_id,name,isin,ticker,quantity').gt('quantity', 0);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const withInfo = new URL(request.url).searchParams.get('info') === '1';
  return Response.json(await refreshPrices(sb, data, fetch, { withInfo }));
}
