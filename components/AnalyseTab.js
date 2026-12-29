'use client';
import { useEffect, useMemo, useState } from 'react';
import { AssetPie } from './Charts.js';
import Modal from './Modal.js';
import AssetDetail from './AssetDetail.js';
import { getSupabase } from '../lib/supabase.js';
import { friendly } from '../lib/errors.js';
import { eur, dateFr } from '../lib/format.js';
import { CLASSES, breakdown, gainOf, fmtPct, r2 } from '../lib/wealth.js';
import { suggestPreset, CONF_LABEL } from '../lib/geo.js';

const PALETTE = ['#7FB2E5', '#F4A0C4', '#7FCBA5', '#F4B183', '#B7A4E3', '#E6C96B', '#9AD0D0', '#C9A7A0', '#A8C686', '#D6A2E8'];
const pct1 = (x) => `${(Math.round(x * 10) / 10).toLocaleString('fr-FR')} %`;
const envOf = (a) => String(a.envelope || a.holder || '');
// Liquidité : bloqué (retraite, épargne salariale), disponible sous conditions (PEA, assurance-vie), sinon disponible.
const BLOCKED = /\b(PER|PERCOL|PERECO|PEE|PEEG|PEI)\b/i;
const COND = /PEA|assurance/i;
const horizon = (a) => (BLOCKED.test(envOf(a)) || a.asset_type === 'PER' ? 'Bloqué (retraite / épargne salariale)'
  : COND.test(envOf(a)) || a.asset_type === 'Assurance-vie' ? 'Disponible sous conditions (PEA, assurance-vie)' : 'Disponible');

function Bars({ items, total, colorAt = (i) => PALETTE[i % PALETTE.length], fmt, onSelect }) {
  if (!items.length) return <p className="muted">Aucune donnée.</p>;
  const max = Math.max(...items.map((x) => Math.abs(x.value)), 1);
  return (
    <div className="rank">
      {items.map((x, i) => (
        <div className={'rankrow' + (onSelect && !x.nosel ? ' clickable' : '')} key={x.name} role={onSelect && !x.nosel ? 'button' : undefined} tabIndex={onSelect && !x.nosel ? 0 : undefined}
          onClick={() => onSelect && !x.nosel && onSelect(x.name)} onKeyDown={(e) => { if (onSelect && !x.nosel && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(x.name); } }}>
          <span className="nm" title={x.name}>{x.name}</span>
          <span className="bar"><i style={{ '--c': x.color || colorAt(i), width: `${(Math.abs(x.value) / max) * 100}%` }} /></span>
          <em>{fmt ? fmt(x) : total ? pct1((x.value / total) * 100) : eur(x.value)}</em>
        </div>
      ))}
    </div>
  );
}

// Pondération par la valeur détenue. pick(a) → [{ label, pct }] ou null (actif non couvert).
function weighted(assets, lat, pick, skip = () => false) {
  let total = 0, covered = 0, missing = [], off = 0;
  const m = new Map(), who = new Map();
  const note = (label, a, amount) => { if (!who.has(label)) who.set(label, []); who.get(label).push({ a, amount }); };
  for (const a of assets) {
    const v = lat[a.id] ? lat[a.id].value : 0;
    if (v <= 0) continue;
    if (skip(a)) { off += v; continue; } // hors marché : ni couvert, ni manquant
    total += v;
    const parts = pick(a);
    if (!parts || !parts.length) { missing.push(a); continue; }
    covered += v;
    let sum = 0;
    for (const p of parts) { m.set(p.label, (m.get(p.label) || 0) + (v * p.pct) / 100); note(p.label, a, (v * p.pct) / 100); sum += p.pct; }
    if (sum < 99) { m.set('Non classé', (m.get('Non classé') || 0) + (v * (100 - sum)) / 100); note('Non classé', a, (v * (100 - sum)) / 100); }
  }
  const items = [...m].map(([name, value]) => ({ name, value: r2(value) })).sort((a, b) => b.value - a.value);
  // Part du patrimoine sans information : affichée comme une ligne à part (pourcentages relatifs au patrimoine total).
  for (const a of missing) note('Sans information', a, lat[a.id] ? lat[a.id].value : 0);
  const gap = r2(total - covered);
  if (gap > 0.5) items.push({ name: 'Sans information', value: gap, color: '#D8D4CC' });
  return { items, total, covered, missing, who, off };
}

export default function AnalyseTab({ d, g = {}, lat, reload }) {
  const assets = d.assets;
  const info = d.info || {};
  const total = useMemo(() => assets.reduce((s, a) => s + Math.max(0, lat[a.id] ? lat[a.id].value : 0), 0), [assets, lat]);
  const [targets, setTargets] = useState({});
  const [tmsg, setTmsg] = useState('');
  const [threshold, setThreshold] = useState('30');
  const [repTab, setRepTab] = useState('class');
  const [detail, setDetail] = useState(null);   // fiche d'une ligne
  const [grp, setGrp] = useState(null);       // { kind: class|env|bank, name } : lignes d'un élément de la répartition
  const [expo, setExpo] = useState(null);       // { kind, label } : lignes concernées par un secteur / une zone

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

  // Trésorerie (comptes courants, livrets) : pas d'exposition de marché, exclue par défaut. Les fonds euros restent dans les zones (obligations zone euro).
  const [cashIn, setCashIn] = useState(false);
  const isCash = (a) => a.asset_class === 'Liquidité' && a.asset_type !== 'Fonds euros';
  const sectors = useMemo(() => weighted(assets, lat, (a) => (info[a.id] && info[a.id].sectors && info[a.id].sectors.length ? info[a.id].sectors.map((s) => ({ label: s.label, pct: s.pct })) : null), (a) => a.asset_class === 'Liquidité'), [assets, lat, info]);
  // Zones : valeurs enregistrées sur l'actif, sinon préréglage suggéré d'après son nom (appliqué automatiquement, sans enregistrement).
  const presetOf = useMemo(() => Object.fromEntries(assets.map((a) => [a.id, suggestPreset(a)])), [assets]);
  const geoOf = (a) => a.geo || (isCash(a) ? (cashIn ? { 'France': 100 } : null) : (presetOf[a.id] ? presetOf[a.id].geo : null));
  const geo = useMemo(() => weighted(assets, lat, (a) => { const g = geoOf(a); return g ? Object.entries(g).map(([label, pct]) => ({ label, pct: Number(pct) })) : null; }, (a) => isCash(a) && !cashIn), [assets, lat, cashIn]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoGeo = assets.filter((a) => !a.geo && !isCash(a) && presetOf[a.id] && lat[a.id] && lat[a.id].value > 0);
  const autoVal = autoGeo.reduce((s, a) => s + lat[a.id].value, 0);
  const guess = autoGeo.filter((a) => presetOf[a.id].conf === 'estime');
  const [gmsg, setGmsg] = useState('');
  async function saveSuggested() {
    setGmsg('');
    try {
      const sb = getSupabase();
      for (const a of autoGeo) { const r = await sb.from('assets').update({ geo: presetOf[a.id].geo }).eq('id', a.id); if (r.error) throw r.error; }
      setGmsg(`${autoGeo.length} ligne${autoGeo.length > 1 ? 's' : ''} enregistrée${autoGeo.length > 1 ? 's' : ''}.`);
      if (reload) reload();
    } catch (e) { setGmsg(/geo/.test(e.message || '') ? 'Colonne absente : relance supabase/008_update.sql (bloc v12).' : friendly(e)); }
  }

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
      <div className="seg" role="group" aria-label="Répartition" style={{ marginBottom: 8 }}>
        {[['class', 'Classe d’actifs'], ['env', 'Enveloppe'], ['bank', 'Banque']].map(([k, l]) => <button key={k} className={repTab === k ? 'on' : ''} onClick={() => setRepTab(k)}>{l}</button>)}
      </div>
      <AssetPie height={380} data={repTab === 'class' ? byClass : repTab === 'env' ? byEnv : byBank} total={total} onSelect={(name) => setGrp({ kind: repTab, name })} />
      <p className="hint">Clique sur un élément de la légende pour voir les lignes concernées.</p>

      <h2>Liquidité et horizon</h2>
      <Bars items={hz} total={total} colorAt={hzColor} />

      <h2>Performance par ligne</h2>
      {perf.rows.length === 0 ? <p className="muted">Renseigne le montant investi des lignes pour voir leur performance.</p> : (
        <>
          <p className="hint">+/- value totale (lignes avec montant investi) : <b className={perf.totalGain < 0 ? 'neg' : 'pos'}>{eur(perf.totalGain, 0)}</b></p>
          {(() => { const mx = Math.max(...perf.rows.map((x) => Math.abs(x.g.abs)), 1); return perf.rows.map((x) => (
            <button type="button" className="rowx" key={x.a.id} onClick={() => setDetail(x.a)}>
              <b>{x.a.name}</b>
              <span className="bar hatch"><i style={{ '--c': x.g.abs < 0 ? '#E8A0A0' : '#7FCBA5', width: `${(Math.abs(x.g.abs) / mx) * 100}%` }} /></span>
              <span className="sub"><span className={x.g.abs < 0 ? 'neg' : 'pos'}>{eur(x.g.abs, 0)} · {fmtPct(x.g.pct)}</span>{perf.totalGain > 0 && x.g.abs > 0 ? ` · ${pct1((x.g.abs / perf.totalGain) * 100)} du gain` : ''}</span>
            </button>
          )); })()}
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
              <span className="cur">{pct1((cur / total) * 100)}<small>{eur(cur, 0)}</small></span>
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
      <div className="covbar"><span>Couverture <b>{pct1(sectors.total ? (sectors.covered / sectors.total) * 100 : 0)}</b> du patrimoine hors liquidités ({sectors.total ? Math.round(sectors.total) : 0} €)</span><span className="bar"><i style={{ width: `${sectors.total ? (sectors.covered / sectors.total) * 100 : 0}%` }} /></span></div>
      {sectors.off > 0 && <p className="hint">Hors marché : {eur(sectors.off, 0)} ({pct1(total ? (sectors.off / total) * 100 : 0)} du patrimoine, liquidités et fonds euros), exclu de ce calcul.</p>}
      <p className="hint">Source : résumés de fonds Yahoo, mis à jour avec « Actualiser les cours »{lastInfo ? ` (dernière fois le ${dateFr(lastInfo.slice(0, 10))})` : ' (aucune mise à jour pour le moment)'}. Clique sur un secteur pour voir les lignes concernées.</p>
      <Bars items={sectors.items} total={sectors.total} onSelect={(label) => setExpo({ kind: 'sector', label })} />

      <h2>Exposition géographique</h2>
      <div className="covbar"><span>Couverture <b>{pct1(geo.total ? (geo.covered / geo.total) * 100 : 0)}</b> du patrimoine{cashIn ? '' : ' hors liquidités'} ({geo.total ? Math.round(geo.total) : 0} €)</span><span className="bar"><i style={{ width: `${geo.total ? (geo.covered / geo.total) * 100 : 0}%` }} /></span></div>
      {geo.off > 0 && <p className="hint">Hors marché : {eur(geo.off, 0)} ({pct1(total ? (geo.off / total) * 100 : 0)} du patrimoine) — comptes courants et livrets, sans exposition de marché, exclus de ce calcul.</p>}
      <label className="check"><input type="checkbox" checked={cashIn} onChange={(e) => setCashIn(e.target.checked)} /> Inclure les liquidités (comptes courants, livrets) comme exposition France</label>
      <p className="hint">Zones enregistrées par actif (Modifier l’actif › Exposition géographique) ; à défaut, préréglage suggéré d’après le nom. Clique sur une zone pour voir les lignes concernées.</p>
      {autoGeo.length > 0 && (
        <div className="warn">
          {autoGeo.length} ligne{autoGeo.length > 1 ? 's' : ''} ({pct1(total ? (autoVal / total) * 100 : 0)} du patrimoine) utilise{autoGeo.length > 1 ? 'nt' : ''} un préréglage automatique, non enregistré
          {guess.length > 0 ? ` — dont ${guess.length} estimation${guess.length > 1 ? 's' : ''} à vérifier (${CONF_LABEL.estime.toLowerCase()})` : ''}.
          <div className="form" style={{ marginTop: 6 }}>
            <button className="btn sm" onClick={saveSuggested}>Enregistrer ces zones sur les lignes</button>
            {gmsg && <span className="hint">{gmsg}</span>}
          </div>
        </div>
      )}
      <Bars items={geo.items} total={geo.total} onSelect={(label) => setExpo({ kind: 'geo', label })} />

      {grp && (() => {
        const keyOf = (a) => (grp.kind === 'class' ? a.asset_class : grp.kind === 'env' ? (a.envelope || a.holder || 'Sans enveloppe') : (a.bank || 'Sans banque'));
        const list = assets.filter((a) => keyOf(a) === grp.name && lat[a.id] && lat[a.id].value > 0).sort((a, b) => lat[b.id].value - lat[a.id].value);
        const sumV = list.reduce((s, a) => s + lat[a.id].value, 0);
        return (
          <Modal title={grp.name} onClose={() => setGrp(null)}>
            <div className="formgrid flat">
              <p className="hint" style={{ margin: 0 }}>{list.length} ligne{list.length > 1 ? 's' : ''} · <b>{eur(sumV, 0)}</b> ({pct1((sumV / total) * 100)} du patrimoine)</p>
              {list.map((a) => (
                <button type="button" className="rowx" key={a.id} onClick={() => { setGrp(null); setDetail(a); }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{a.name}</b><b>{eur(lat[a.id].value, 0)}</b></span>
                  <span className="sub">{pct1((lat[a.id].value / total) * 100)} du patrimoine · {a.bank || ''}{a.envelope ? ` · ${a.envelope}` : ''}</span>
                </button>
              ))}
            </div>
          </Modal>
        );
      })()}
      {expo && (() => {
        const src = expo.kind === 'sector' ? sectors : geo;
        const list = (src.who.get(expo.label) || []).slice().sort((a, b) => b.amount - a.amount);
        const sumAmt = list.reduce((x, y) => x + y.amount, 0);
        return (
          <Modal title={`${expo.kind === 'sector' ? 'Secteur' : 'Zone'} · ${expo.label}`} onClose={() => setExpo(null)}>
            <div className="formgrid flat">
              <p className="hint" style={{ margin: 0 }}>{list.length} ligne{list.length > 1 ? 's' : ''} · <b>{eur(sumAmt, 0)}</b> ({pct1((sumAmt / (src.total || total)) * 100)} {expo.kind === 'geo' && cashIn ? 'du patrimoine' : 'du patrimoine hors liquidités'})</p>
              {list.map(({ a, amount }) => (
                <button type="button" className="rowx" key={a.id} onClick={() => { setExpo(null); setDetail(a); }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{a.name}</b><b>{eur(amount, 0)}</b></span>
                  <span className="sub">{pct1(lat[a.id] && lat[a.id].value ? (amount / lat[a.id].value) * 100 : 0)} de la ligne · {a.bank || ''}{a.envelope ? ` · ${a.envelope}` : ''}</span>
                </button>
              ))}
            </div>
          </Modal>
        );
      })()}
      {detail && <AssetDetail asset={detail} assets={assets} g={g} info={info} onClose={() => setDetail(null)} onChange={reload} />}
    </div>
  );
}
