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
export async function refreshPrices(sb, assets, f = fetch, opts = {}) {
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
      // Résumé du fonds (frais, secteurs, lignes) : seulement sur demande (bouton), jamais par la tâche planifiée.
      if (opts.withInfo) {
        const s = await fetchSummary(symbol, f);
        if (s.summary) {
          const up = await sb.from('asset_info').upsert({ asset_id: a.id, owner_id: a.owner_id, fetched_at: new Date().toISOString(), info: { ...s.summary, ticker: symbol } }, { onConflict: 'asset_id' });
          if (up.error) out.errors.push(`${a.name} : résumé non enregistré (${up.error.message})`); else out.infos = (out.infos || 0) + 1;
        } else out.skipped.push(`${a.name} : résumé Yahoo indisponible`);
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

// Historique des cours de clôture : [{ date, close }] (range : 1mo, 3mo, 6mo, 1y, 5y).
export async function fetchHistory(symbol, range = '1y', f = fetch) {
  const j = await getJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`, f);
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp) return [];
  const closes = (res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [];
  const out = [];
  res.timestamp.forEach((t, i) => { if (typeof closes[i] === 'number') out.push({ date: parisDate(t), close: closes[i] }); });
  return out;
}

const raw = (x) => (x && typeof x === 'object' ? x.raw : x);
const SECTORS = {
  realestate: 'Immobilier', consumer_cyclical: 'Consommation cyclique', basic_materials: 'Matériaux', consumer_defensive: 'Consommation défensive',
  technology: 'Technologie', communication_services: 'Communication', financial_services: 'Finance', utilities: 'Services publics',
  industrials: 'Industrie', energy: 'Énergie', healthcare: 'Santé',
};

// Résumé d'un fonds / ETF (frais, principales lignes, secteurs). Yahoo exige un cookie + un « crumb » : endpoint fragile,
// on ne lève jamais d'erreur : { summary: null } si indisponible. La répartition géographique n'est pas fournie.
let crumbCache = null; // { cookies, crumb, at }
export async function fetchSummary(symbol, f = fetch) {
  try {
    if (!crumbCache || Date.now() - crumbCache.at > 600000) {
      const c = await f('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual', cache: 'no-store' });
      const ck = (c.headers.getSetCookie ? c.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; ');
      const cr = await f('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: ck }, cache: 'no-store' });
      if (!cr.ok) return { summary: null };
      crumbCache = { cookies: ck, crumb: (await cr.text()).trim(), at: Date.now() };
    }
    const { cookies, crumb } = crumbCache;
    const mods = 'price,summaryDetail,fundProfile,topHoldings,defaultKeyStatistics';
    const r = await f(`https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${mods}&crumb=${encodeURIComponent(crumb)}`,
      { headers: { 'User-Agent': UA, Cookie: cookies, Accept: 'application/json' }, cache: 'no-store' });
    if (!r.ok) return { summary: null };
    const res = (await r.json()).quoteSummary.result[0];
    const fp = res.fundProfile || {}, th = res.topHoldings || {}, sd = res.summaryDetail || {}, pr = res.price || {}, ks = res.defaultKeyStatistics || {};
    const fees = fp.feesExpensesInvestment || {};
    const sectors = (th.sectorWeightings || []).flatMap((o) => Object.entries(o)).map(([k, v]) => ({ label: SECTORS[k] || k, pct: raw(v) * 100 })).filter((s) => s.pct > 0).sort((a, b) => b.pct - a.pct);
    return {
      summary: {
        name: pr.longName || pr.shortName || null,
        currency: pr.currency || null,
        category: fp.categoryName || null,
        family: fp.family || null,
        fee: raw(fees.annualReportExpenseRatio) != null ? raw(fees.annualReportExpenseRatio) * 100 : (raw(fees.netExpRatio) != null ? raw(fees.netExpRatio) * 100 : null),
        yield: raw(sd.yield) != null ? raw(sd.yield) * 100 : (raw(sd.dividendYield) != null ? raw(sd.dividendYield) * 100 : null),
        high52: raw(sd.fiftyTwoWeekHigh) ?? null, low52: raw(sd.fiftyTwoWeekLow) ?? null,
        totalAssets: raw(ks.totalAssets) ?? null,
        holdings: (th.holdings || []).map((h) => ({ name: h.holdingName || h.symbol, pct: raw(h.holdingPercent) * 100 })).filter((h) => h.pct > 0),
        sectors,
      },
    };
  } catch (e) { return { summary: null }; }
}
