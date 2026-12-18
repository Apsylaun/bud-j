'use client';
import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import Modal from './Modal.js';
import BankIcon from './BankIcon.js';
import { FilterMenu, Checklist } from './FilterMenu.js';
import { getSupabase } from '../lib/supabase.js';
import { eur, dateFr } from '../lib/format.js';
import { gainOf, fmtPct } from '../lib/wealth.js';
import { pushUndo } from '../lib/undo.js';
import { friendly } from '../lib/errors.js';

const COLORS = ['#7FB2E5', '#F4A0C4', '#7FCBA5', '#F4B183', '#B7A4E3', '#E6C96B'];
const RANGES = [['1M', 31], ['3M', 92], ['6M', 183], ['1A', 366]];
const num = (x, d = 2) => (x == null ? '–' : Number(x).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

async function fetchInfo(asset, summary) {
  const { data } = await getSupabase().auth.getSession();
  const q = new URLSearchParams();
  if (asset.ticker) q.set('ticker', asset.ticker);
  if (asset.isin) q.set('isin', asset.isin);
  if (!summary) q.set('summary', '0');
  const res = await fetch(`/api/prices/info?${q}`, { headers: { Authorization: `Bearer ${data.session ? data.session.access_token : ''}` } });
  if (!res.ok) throw new Error(`Erreur ${res.status}`);
  return res.json();
}

// Série d'un actif : cours de marché (Yahoo, 1 an) si disponible, sinon valeurs enregistrées dans l'app.
const ownSeries = (list) => (list || []).map((p) => ({ date: p.date, v: p.value }));

export default function AssetDetail({ asset, assets, g, info = {}, onClose, onChange }) {
  const gradId = `ad${asset.id}`.replace(/[^a-zA-Z0-9]/g, '');
  const [hmsg, setHmsg] = useState('');
  const own = g[asset.id] || [];
  const last = own.length ? own[own.length - 1] : null;
  const stored = info[asset.id] || null; // résumé enregistré lors de la dernière actualisation des cours
  const [hist, setHist] = useState(null);   // historique de marché, chargé seulement sur demande
  const [loading, setLoading] = useState(false);
  const [histErr, setHistErr] = useState('');
  const [range, setRange] = useState('1A');
  const [others, setOthers] = useState([]);
  const [extra, setExtra] = useState({}); // id → série de marché des autres lignes
  const [hover, setHover] = useState(null);

  // Historique de marché (Yahoo) : uniquement à la demande, pour ne faire d'appels que quand on le souhaite.
  async function loadHistory() {
    setLoading(true); setHistErr('');
    try { const j = await fetchInfo(asset, false); setHist(j.history || []); if (!(j.history || []).length) setHistErr('Aucun historique renvoyé pour ce placement.'); }
    catch (e) { setHistErr('Historique indisponible pour le moment.'); } finally { setLoading(false); }
  }

  // Lignes à superposer : cours de marché si l'actif a un ISIN / ticker, sinon ses valeurs enregistrées.
  useEffect(() => {
    let off = false;
    if (!hist) return undefined; // pas d'appel réseau tant que l'historique de marché n'a pas été demandé
    for (const id of others) {
      const a = assets.find((x) => x.id === id);
      if (!a || extra[id] !== undefined) continue;
      if (a.ticker || a.isin) fetchInfo(a, false).then((j) => { if (!off) setExtra((e) => ({ ...e, [id]: (j.history || []).map((h) => ({ date: h.date, v: h.close })) })); }).catch(() => { if (!off) setExtra((e) => ({ ...e, [id]: null })); });
      else setExtra((e) => ({ ...e, [id]: null }));
    }
    return () => { off = true; };
  }, [others, hist]); // eslint-disable-line react-hooks/exhaustive-deps

  const market = hist && hist.length ? hist.map((h) => ({ date: h.date, v: h.close })) : null;
  const mainSeries = market || ownSeries(own);
  const normalized = others.length > 0;

  const chart = useMemo(() => {
    const from = daysAgo(RANGES.find((r) => r[0] === range)[1]);
    const lines = [{ key: 'main', label: asset.name, series: mainSeries }];
    for (const id of others) {
      const a = assets.find((x) => x.id === id);
      if (a) lines.push({ key: id, label: a.name, series: extra[id] || ownSeries(g[id]) });
    }
    const cut = lines.map((l) => ({ ...l, series: l.series.filter((p) => p.date >= from) })).filter((l) => l.series.length);
    if (!cut.length) return { data: [], lines: [] };
    const start = normalized ? cut.reduce((m, l) => (l.series[0].date > m ? l.series[0].date : m), '') : '';
    const dates = [...new Set(cut.flatMap((l) => l.series.map((p) => p.date)))].filter((d) => d >= start).sort();
    const data = dates.map((d) => ({ date: d }));
    for (const l of cut) {
      let i = 0, cur = null, base = null;
      for (const row of data) {
        while (i < l.series.length && l.series[i].date <= row.date) { cur = l.series[i].v; i++; }
        if (cur != null && base == null) base = cur;
        if (cur != null) row[l.key] = normalized ? Math.round((cur / base) * 10000) / 100 : cur;
      }
    }
    return { data, lines: cut };
  }, [mainSeries, others, extra, range, normalized, g, assets, asset.name]);

  // Variations (marché si possible, sinon valeurs enregistrées).
  const variation = (days) => {
    const s = mainSeries;
    if (s.length < 2) return null;
    const lastP = s[s.length - 1];
    const ref = [...s].reverse().find((p) => p.date <= daysAgo(days));
    return ref && ref.v > 0 ? ((lastP.v - ref.v) / ref.v) * 100 : null;
  };
  const gain = last ? gainOf(asset, last.value) : null;
  const qty = Number(asset.quantity) || 0;
  // Valeur à l'unité : dernier cours de marché, sinon valeur ÷ quantité. PRU : montant investi ÷ quantité.
  const unit = market ? market[market.length - 1].v : (qty > 0 && last ? last.value / qty : null);
  const pru = qty > 0 && Number(asset.invested) > 0 ? Number(asset.invested) / qty : null;
  const sum = stored;
  async function delValue(v) {
    const { error } = await getSupabase().from('asset_values').delete().eq('id', v.id);
    if (error) { setHmsg(friendly(error)); return; }
    pushUndo('Suppression de relevé', async () => {
      const r = await getSupabase().from('asset_values').insert({ id: v.id, asset_id: asset.id, date: v.date, value: v.value });
      if (r.error) throw r.error;
    });
    if (onChange) onChange();
  }
  const choices = assets.filter((a) => a.id !== asset.id && (g[a.id] || a.ticker || a.isin));

  return (
    <Modal title={asset.name} onClose={onClose}>
      <div className="assetdet">
        <p className="hint" style={{ margin: 0 }}>
          <BankIcon bank={asset.bank} size={16} /> {asset.bank || ''} {asset.envelope ? `· ${asset.envelope}` : ''}<br />
          {asset.isin ? `ISIN ${asset.isin}` : 'ISIN non renseigné'} · {asset.ticker ? `Ticker ${asset.ticker}` : stored && stored.ticker ? `Ticker ${stored.ticker}` : 'Ticker non renseigné'} · Devise {(sum && sum.currency) || 'EUR'}
        </p>

        <div className="bigval">
          {last ? eur(last.value, 2) : '–'}
          {gain && <span className={'gl ' + (gain.abs < 0 ? 'neg' : 'pos')}>{gain.abs > 0 ? '+' : ''}{eur(gain.abs, 2)} ({fmtPct(gain.pct)})</span>}
          <small>{last ? ` au ${dateFr(last.date)}` : ''}</small>
        </div>

        <div className="kv3">
          <div><small>Quantité</small><b>{qty > 0 ? num(qty, 4) : '–'}</b></div>
          <div><small>PRU</small><b>{pru != null ? eur(pru, 2) : '–'}</b></div>
          <div><small>Valeur unitaire</small><b>{unit != null ? eur(unit, 2) : '–'}</b></div>
        </div>

        <table className="vartab" style={{ marginTop: 8 }}>
          <thead><tr><th /><th>1 jour</th><th>1 semaine</th><th>1 mois</th></tr></thead>
          <tbody>
            <tr>
              <td>Variation</td>
              {[1, 7, 31].map((d) => { const v = variation(d); return <td key={d} className={v != null && v < 0 ? 'neg' : v != null ? 'pos' : ''}>{v == null ? '–' : fmtPct(v)}</td>; })}
            </tr>
          </tbody>
        </table>

        <h3>Évolution</h3>
        <div className="form" style={{ alignItems: 'center' }}>
          <div className="seg">{RANGES.map(([k]) => <button key={k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{k}</button>)}</div>
          {choices.length > 0 && (
            <FilterMenu label="Comparer avec" summary={others.length ? `${others.length}` : ''} active={others.length > 0}>
              <Checklist options={choices.map((a) => ({ value: a.id, label: a.name }))} value={others} onChange={setOthers} />
            </FilterMenu>
          )}
        </div>
        <p className="hint" style={{ margin: '4px 0' }}>
          {normalized ? 'Base 100 au début de la période commune.' : market ? 'Cours de marché (Yahoo Finance), en €.' : 'Valeurs enregistrées dans l’app.'}
          {loading ? ' Chargement…' : ''} {histErr}
        </p>
        {!market && (asset.ticker || asset.isin) && <button type="button" className="btn ghost sm" disabled={loading} onClick={loadHistory}>Charger l’historique de marché (1 an)</button>}
        {chart.data.length > 1 ? (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={chart.data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                {chart.lines.map((l, i) => (
                  <linearGradient key={l.key} id={`${gradId}${i}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={COLORS[i % COLORS.length]} stopOpacity={0.35} /><stop offset="100%" stopColor={COLORS[i % COLORS.length]} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d) => dateFr(d).slice(0, 5)} tick={{ fontSize: 12, fill: 'var(--muted)' }} minTickGap={24} />
              <YAxis width={52} domain={['auto', 'auto']} tick={{ fontSize: 12, fill: 'var(--muted)' }} tickFormatter={(v) => num(v, normalized ? 0 : 0)} />
              <Tooltip labelFormatter={(d) => dateFr(d)} formatter={(v) => (normalized ? num(v, 1) : eur(v, 2))} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)' }} />
              {chart.lines.length > 1 && <Legend onMouseEnter={(o) => setHover(o.dataKey)} onMouseLeave={() => setHover(null)} />}
              {chart.lines.map((l, i) => (
                <Area key={l.key} type="monotone" dataKey={l.key} name={l.label} stroke={COLORS[i % COLORS.length]} fill={`url(#${gradId}${i})`}
                  strokeWidth={l.key === 'main' ? 2.5 : 2} strokeOpacity={l.key === 'main' || hover === l.key ? 1 : 0.4} fillOpacity={l.key === 'main' || hover === l.key ? 1 : 0.35}
                  dot={false} activeDot={{ r: 4 }} isAnimationActive={false} connectNulls
                  onMouseEnter={() => setHover(l.key)} onMouseLeave={() => setHover(null)} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        ) : <p className="muted">Pas assez de points sur cette période.</p>}

        <h3>Résumé du fonds</h3>
        {!sum && <p className="muted">Aucun résumé enregistré. Il est récupéré avec « Actualiser les cours » (Patrimoine) pour les placements cotés avec ISIN ou ticker.</p>}
        {sum && (
          <>
            <div className="kv">
              {sum.fee != null && <div><small>Frais annuels</small><b>{num(sum.fee)} %</b></div>}
              {sum.yield != null && <div><small>Rendement du dividende</small><b>{num(sum.yield)} %</b></div>}
              {sum.category && <div><small>Catégorie</small><b>{sum.category}</b></div>}
              {sum.family && <div><small>Société</small><b>{sum.family}</b></div>}
              {sum.totalAssets != null && <div><small>Encours</small><b>{eur(sum.totalAssets, 0)}</b></div>}
              {sum.low52 != null && sum.high52 != null && <div><small>Plus bas / haut 52 sem.</small><b>{num(sum.low52)} – {num(sum.high52)}</b></div>}
            </div>
            {sum.holdings && sum.holdings.length > 0 && <>
              <h3>Principales lignes</h3>
              {sum.holdings.slice(0, 10).map((h) => (
                <div className="barrow" key={h.name}><span>{h.name}</span><span className="bar"><i style={{ width: `${Math.min(100, h.pct * 4)}%` }} /></span><b>{num(h.pct, 1)} %</b></div>
              ))}
            </>}
            {sum.sectors && sum.sectors.length > 0 && <>
              <h3>Répartition par secteur</h3>
              {sum.sectors.map((s) => (
                <div className="barrow" key={s.label}><span>{s.label}</span><span className="bar"><i style={{ width: `${Math.min(100, s.pct * 2)}%` }} /></span><b>{num(s.pct, 1)} %</b></div>
              ))}
            </>}
            <p className="hint">Données Yahoo Finance, indicatives{sum.fetched_at ? ` · mises à jour le ${dateFr(sum.fetched_at.slice(0, 10))}` : ''}. La répartition géographique se saisit dans « Modifier l’actif » (voir l’onglet Analyse).</p>
          </>
        )}

        <h3>Historique des valeurs</h3>
        {hmsg && <p className="err">{hmsg}</p>}
        {own.length === 0 && <p className="muted">Aucune valeur enregistrée.</p>}
        {[...own].reverse().map((h, i, arr) => {
          const prev = arr[i + 1];
          return (
            <div className="histrow" key={h.id}>
              <span>{dateFr(h.date)} <span className="muted">{prev && prev.value ? fmtPct(((h.value - prev.value) / prev.value) * 100) : ''}</span></span>
              <span className="form"><b>{eur(h.value, 2)}</b><button className="btn danger sm" onClick={() => delValue(h)}>Suppr.</button></span>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
