import { createClient } from '@supabase/supabase-js';
import { resolveTicker, fetchHistory, fetchSummary } from '../../../../lib/prices.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Fiche d'un placement : historique (1 an) + résumé du fonds. Réservé aux utilisateurs connectés (jeton Supabase).
export async function GET(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return new Response('Unauthorized', { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const u = await sb.auth.getUser(token);
  if (u.error || !u.data.user) return new Response('Unauthorized', { status: 401 });

  const url = new URL(request.url);
  let ticker = (url.searchParams.get('ticker') || '').trim();
  const isin = (url.searchParams.get('isin') || '').trim();
  const withSummary = url.searchParams.get('summary') !== '0';
  if ((ticker && !/^[A-Za-z0-9.^=_-]{1,20}$/.test(ticker)) || (isin && !/^[A-Z0-9]{12}$/.test(isin))) return Response.json({ error: 'Paramètres invalides' }, { status: 400 });
  try {
    if (!ticker && isin) ticker = await resolveTicker(isin);
    if (!ticker) return Response.json({ ticker: null, history: [], summary: null });
    const [history, s] = await Promise.all([fetchHistory(ticker, '1y').catch(() => []), withSummary ? fetchSummary(ticker) : { summary: null }]);
    return Response.json({ ticker, history, summary: s.summary });
  } catch (e) { return Response.json({ ticker, history: [], summary: null, error: String(e.message || e) }); }
}
