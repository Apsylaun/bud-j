'use client';
import { useEffect, useMemo, useState } from 'react';
import { Donut } from './Charts.js';
import { getSupabase } from '../lib/supabase.js';
import { friendly } from '../lib/errors.js';
import { eur, dateFr } from '../lib/format.js';
import { CLASSES, breakdown, gainOf, fmtPct, r2 } from '../lib/wealth.js';
import { ZONES } from '../lib/geo.js';

const PALETTE = ['#7FB2E5', '#F4A0C4', '#7FCBA5', '#F4B183', '#B7A4E3', '#E6C96B', '#9AD0D0', '#C9A7A0', '#A8C686', '#D6A2E8'];
const pct1 = (x) => `${(Math.round(x * 10) / 10).toLocaleString('fr-FR')} %`;
const envOf = (a) => String(a.envelope || a.holder || '');
// Liquidité : bloqué (retraite, épargne salariale), disponible sous conditions (PEA, assurance-vie), sinon disponible.
const BLOCKED = /\b(PER|PERCOL|PERECO|PEE|PEEG|PEI)\b/i;
const COND = /PEA|assurance/i;
const horizon = (a) => (BLOCKED.test(envOf(a)) || a.asset_type === 'PER' ? 'Bloqué (retraite / épargne salariale)'
  : COND.test(envOf(a)) || a.asset_type === 'Assurance-vie' ? 'Disponible sous conditions (PEA, assurance-vie)' : 'Disponible');

function Bars({ items, total, colorAt = (i) => PALETTE[i % PALETTE.length], fmt }) {
  if (!items.length) return <p className="muted">Aucune donnée.</p>;
  const max = Math.max(...items.map((x) => Math.abs(x.value)), 1);
  return (
    <div className="rank">
      {items.map((x, i) => (
        <div className="rankrow" key={x.name}>
          <span className="nm" title={x.name}>{x.name}</span>
          <span className="bar"><i style={{ '--c': x.color || colorAt(i), width: `${(Math.abs(x.value) / max) * 100}%` }} /></span>
          <em>{fmt ? fmt(x) : total ? pct1((x.value / total) * 100) : eur(x.value)}</em>
        </div>
      ))}
    </div>
  );
}

// Pondération par la valeur détenue. pick(a) → [{ label, pct }] ou null (actif non couvert).
function weighted(assets, lat, pick) {
  let total = 0, covered = 0, missing = [];
  const m = new Map();
  for (const a of assets) {
    const v = lat[a.id] ? lat[a.id].value : 0;
    if (v <= 0) continue;
    total += v;
    const parts = pick(a);
    if (!parts || !parts.length) { missing.push(a); continue; }
    covered += v;
    let sum = 0;
    for (const p of parts) { m.set(p.label, (m.get(p.label) || 0) + (v * p.pct) / 100); sum += p.pct; }
    if (sum < 99) m.set('Non classé', (m.get('Non classé') || 0) + (v * (100 - sum)) / 100);
  }
  const items = [...m].map(([name, value]) => ({ name, value: r2(value) })).sort((a, b) => b.value - a.value);
  return { items, total, covered, missing, sum: items.reduce((s, x) => s + x.value, 0) };
}

export default function AnalyseTab({ d, lat }) {
  const assets = d.assets;
  const info = d.info || {};
  const total = useMemo(() => assets.reduce((s, a) => s + Math.max(0, lat[a.id] ? lat[a.id].value : 0), 0), [assets, lat]);
  const [targets, setTargets] = useState({});
  const [tmsg, setTmsg] = useState('');
  const [threshold, setThreshold] = useState('30');

  useEffect(() => {
    let off = false;
    getSupabase().from('allocation_targets').select('class,pct').then(({ data, error }) => {
      if (off || error || !data) return;
      setTargets(Object.fromEntries(data.map((r) => [r.class, String(r.pct)])));
    });
    return () => { off = true; };
  }, []);

  const byClass = useMemo(() => breakdown(assets, lat, 'class'), [assets, lat]);
  const byEnv = useMemo(() => breakdown(assets, lat, 'holder'), [assets, lat]);
  const byBank = useMemo(() => breakdown(assets, lat, 'bank'), [assets, lat]);
  const classVal = Object.fromEntries(byClass.map((x) => [x.name, x.value]));

  const hz = useMemo(() => {
    const m = new Map();
    for (const a of assets) { const v = lat[a.id] ? lat[a.id].value : 0; if (v > 0) m.set(horizon(a), (m.get(horizon(a)) || 0) + v); }
    return ['Disponible', 'Disponible sous conditions (PEA, assurance-vie)', 'Bloqué (retraite / épargne salariale)'].map((k) => ({ name: k, value: r2(m.get(k) || 0) })).filter((x) => x.value > 0);
  }, [assets, lat]);
  const hzColor = (i) => ['#7FCBA5', '#F4B183', '#B7A4E3'][i % 3];

  const perf = useMemo(() => {
    const rows = assets.map((a) => ({ a, v: lat[a.id] ? lat[a.id].value : null })).map((x) => ({ ...x, g: x.v != null ? gainOf(x.a, x.v) : null })).filter((x) => x.g);
    const totalGain = rows.reduce((s, x) => s + x.g.abs, 0);
    return { rows: rows.sort((a, b) => b.g.abs - a.g.abs), totalGain };
  }, [assets, lat]);

  const sectors = useMemo(() => weighted(assets, lat, (a) => (info[a.id] && info[a.id].sectors && info[a.id].sectors.length ? info[a.id].sectors.map((s) => ({ label: s.label, pct: s.pct })) : null)), [assets, lat, info]);
  const geo = useMemo(() => weighted(assets, lat, (a) => (a.geo ? Object.entries(a.geo).map(([label, pct]) => ({ label, pct: Number(pct) })) : null)), [assets, lat]);

  const lines = assets.map((a) => ({ a, v: lat[a.id] ? lat[a.id].value : 0 })).filter((x) => x.v > 0).sort((x, y) => y.v - x.v);
  const th = Number(String(threshold).replace(',', '.')) || 0;
  const bigLines = th > 0 ? lines.filter((x) => (x.v / total) * 100 > th) : [];
  const bigEnv = byEnv.filter((x) => (x.value / total) * 100 > 50);
  const bigBank = byBank.filter((x) => (x.value / total) * 100 > 50);

  const tSum = CLASSES.reduce((s, c) => s + (Number(String(targets[c] || '').replace(',', '.')) || 0), 0);
  async function saveTargets() {
    setTmsg('');
    try {
      const sb = getSupabase();
      const rows = CLASSES.filter((c) => (targets[c] ?? '') !== '').map((c) => ({ class: c, pct: Number(String(targets[c]).replace(',', '.')) || 0 }));
      const empty = CLASSES.filter((c) => (targets[c] ?? '') === '');
      if (rows.length) { const r = await sb.from('allocation_targets').upsert(rows, { onConflict: 'owner_id,class' }); if (r.error) throw r.error; }
      if (empty.length) { const r = await sb.from('allocation_targets').delete().in('class', empty); if (r.error) throw r.error; }
      setTmsg('Allocation cible enregistrée.');
    } catch (e) { setTmsg(/allocation_targets/.test(e.message || '') ? 'Table absente : relance supabase/008_update.sql.' : friendly(e)); }
  }

  const lastInfo = Object.values(info).map((x) => x.fetched_at).filter(Boolean).sort().pop();

  if (!total) return <p className="muted">Aucun actif valorisé pour le moment.</p>;
  return (
    <div className="anal">
      <p className="hint">Patrimoine analysé : <b>{eur(total)}</b> sur {lines.length} ligne{lines.length > 1 ? 's' : ''}.</p>

      <h2>Répartition</h2>
      <div className="anal-grid">
        <div><h3>Par classe d’actifs</h3><Donut data={byClass} total={total} /></div>
        <div><h3>Par enveloppe</h3><Donut data={byEnv} total={total} /></div>
        <div><h3>Par banque</h3><Donut data={byBank} total={total} /></div>
      </div>

      <h2>Liquidité et horizon</h2>
      <Bars items={hz} total={total} colorAt={hzColor} />

      <h2>Performance par ligne</h2>
      {perf.rows.length === 0 ? <p className="muted">Renseigne le montant investi des lignes pour voir leur performance.</p> : (
        <>
          <p className="hint">+/- value totale (lignes avec montant investi) : <b className={perf.totalGain < 0 ? 'neg' : 'pos'}>{eur(perf.totalGain, 0)}</b></p>
          <Bars items={perf.rows.map((x) => ({ name: x.a.name, value: x.g.abs, color: x.g.abs < 0 ? '#E8A0A0' : '#7FCBA5', pct: x.g.pct, share: perf.totalGain ? (x.g.abs / perf.totalGain) * 100 : 0 }))}
            fmt={(x) => `${eur(x.value, 0)} · ${fmtPct(x.pct)}${perf.totalGain > 0 && x.value > 0 ? ` · ${pct1(x.share)} du gain` : ''}`} />
        </>
      )}

      <h2>Allocation cible et rééquilibrage</h2>
      <div className="atable" style={{ padding: 8 }}>
        {CLASSES.map((c) => {
          const cur = classVal[c] || 0;
          const tgt = Number(String(targets[c] || '').replace(',', '.')) || 0;
          const gap = r2((tgt / 100) * total - cur);
          return (
            <div className="alloc" key={c}>
              <span>{c}</span>
              <span className="muted">{pct1((cur / total) * 100)} · {eur(cur, 0)}</span>
              <label className="fld mini"><span>Cible %</span><input type="text" inputMode="decimal" value={targets[c] ?? ''} onChange={(e) => setTargets({ ...targets, [c]: e.target.value })} /></label>
              <b className={targets[c] === undefined || targets[c] === '' ? 'muted' : gap > 0 ? 'pos' : gap < 0 ? 'neg' : ''}>
                {targets[c] === undefined || targets[c] === '' ? '—' : Math.abs(gap) < 1 ? 'Aligné' : gap > 0 ? `Acheter ${eur(gap, 0)}` : `Vendre ${eur(-gap, 0)}`}
              </b>
            </div>
          );
        })}
        <div className="form" style={{ marginTop: 8 }}>
          <button className="btn sm" onClick={saveTargets}>Enregistrer la cible</button>
          <span className={'hint' + (tSum > 0 && Math.abs(tSum - 100) > 0.6 ? ' neg' : '')}>Total des cibles : {pct1(tSum)}{tSum > 0 && Math.abs(tSum - 100) > 0.6 ? ' (devrait faire 100 %)' : ''}</span>
          {tmsg && <span className="hint">{tmsg}</span>}
        </div>
      </div>

      <h2>Concentration</h2>
      <div className="form" style={{ alignItems: 'center' }}>
        <label className="fld mini"><span>Alerte si une ligne dépasse (%)</span><input type="text" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
      </div>
      {bigLines.length === 0 && bigEnv.length === 0 && bigBank.length === 0 ? <p className="hint">Aucune concentration au-dessus des seuils (ligne : {th} %, enveloppe ou banque : 50 %).</p> : (
        <ul className="alerts">
          {bigLines.map((x) => <li key={x.a.id}>⚠ <b>{x.a.name}</b> pèse {pct1((x.v / total) * 100)} du patrimoine.</li>)}
          {bigEnv.map((x) => <li key={x.name}>⚠ L’enveloppe <b>{x.name}</b> pèse {pct1((x.value / total) * 100)}.</li>)}
          {bigBank.map((x) => <li key={x.name}>⚠ La banque <b>{x.name}</b> concentre {pct1((x.value / total) * 100)}.</li>)}
        </ul>
      )}

      <h2>Exposition sectorielle</h2>
      <p className="hint">
        Source : résumés de fonds Yahoo, mis à jour avec « Actualiser les cours »{lastInfo ? ` (dernière fois le ${dateFr(lastInfo.slice(0, 10))})` : ' (aucune mise à jour pour le moment)'}.
        Couverture : <b>{pct1(total ? (sectors.covered / total) * 100 : 0)}</b> du patrimoine.
      </p>
      <Bars items={sectors.items} total={sectors.sum} />

      <h2>Exposition géographique</h2>
      <p className="hint">Saisie par actif (Modifier l’actif › Exposition géographique) avec préréglages approximatifs. Couverture : <b>{pct1(total ? (geo.covered / total) * 100 : 0)}</b> du patrimoine.</p>
      <Bars items={geo.items} total={geo.sum} />
      {geo.missing.length > 0 && <p className="hint">Sans zone : {geo.missing.slice(0, 6).map((a) => a.name).join(', ')}{geo.missing.length > 6 ? ` … (+${geo.missing.length - 6})` : ''}.</p>}
    </div>
  );
}
