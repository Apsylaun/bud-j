// Cours automatiques : Yahoo Finance (endpoint public non officiel, sans clé). Utilisé côté serveur uniquement.
// Valeur d'une ligne = quantité × dernier cours, enregistrée dans asset_values (source « api »).
// Les valeurs saisies à la main le même jour ne sont jamais écrasées.
const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const UA = 'Mozilla/5.0 (compatible; Bud-J/1.0)';
const r2 = (x) => Math.round(x * 100) / 100;
const parisDate = (sec) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(sec * 1000));

async function getJson(path, f) {
  let last = null;
  for (const h of HOSTS) {
    try {
      const res = await f(`https://${h}${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, cache: 'no-store' });
      if (res.ok) return await res.json();
      last = new Error(`Yahoo ${res.status}`);
    } catch (e) { last = e; }
  }
  throw last || new Error('Yahoo indisponible');
}

// ISIN → symbole Yahoo (de préférence une cotation Euronext Paris « .PA », sinon une autre en euros).
export async function resolveTicker(isin, f = fetch) {
  const j = await getJson(`/v1/finance/search?q=${encodeURIComponent(isin)}&quotesCount=8&newsCount=0`, f);
  const q = (j.quotes || []).filter((x) => x.symbol && ['ETF', 'EQUITY', 'MUTUALFUND'].includes(String(x.quoteType || '').toUpperCase()));
  const pick = q.find((x) => /\.PA$/i.test(x.symbol)) || q.find((x) => /\.(AS|MI|DE|BR|LS)$/i.test(x.symbol)) || q[0];
  return pick ? pick.symbol : null;
}

// Dernier cours : { price, date, currency } ou lève une erreur.
export async function fetchQuote(symbol, f = fetch) {
  const j = await getJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, f);
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  const m = res && res.meta;
  if (!m || typeof m.regularMarketPrice !== 'number') throw new Error(`Pas de cours pour ${symbol}`);
  return { price: m.regularMarketPrice, date: parisDate(m.regularMarketTime || Date.now() / 1000), currency: m.currency || null };
}

// Met à jour les actifs fournis (ayant quantité et ISIN ou ticker). sb : client Supabase (RLS de l'utilisateur, ou service_role pour la tâche planifiée).
export async function refreshPrices(sb, assets, f = fetch) {
  const out = { updated: 0, skipped: [], errors: [] };
  for (const a of assets) {
    const qty = Number(a.quantity);
    if (!(qty > 0) || (!a.ticker && !a.isin)) continue;
    try {
      let symbol = a.ticker;
      if (!symbol) {
        symbol = await resolveTicker(a.isin, f);
        if (!symbol) { out.errors.push(`${a.name} : ticker introuvable pour ${a.isin}`); continue; }
        await sb.from('assets').update({ ticker: symbol }).eq('id', a.id); // mémorisé pour les prochaines fois
      }
      const q = await fetchQuote(symbol, f);
      if (q.currency && q.currency !== 'EUR') { out.skipped.push(`${a.name} : cotée en ${q.currency}`); continue; }
      const ex = await sb.from('asset_values').select('id,source').eq('asset_id', a.id).eq('date', q.date).limit(1);
      if (ex.error) throw ex.error;
      const row = { value: r2(qty * q.price), price: q.price, source: 'api' };
      if (ex.data && ex.data.length) {
        if (ex.data[0].source === 'manual') { out.skipped.push(`${a.name} : valeur manuelle déjà saisie le ${q.date}`); continue; }
        const u = await sb.from('asset_values').update(row).eq('id', ex.data[0].id);
        if (u.error) throw u.error;
      } else {
        const i = await sb.from('asset_values').insert({ asset_id: a.id, owner_id: a.owner_id, date: q.date, ...row });
        if (i.error) throw i.error;
      }
      out.updated += 1;
    } catch (e) { out.errors.push(`${a.name} : ${e.message || e}`); }
  }
  return out;
}
