'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { loadAccounts, loadBalances } from '../../lib/data.js';
import { CLASSES, RANGES, KINDS, loadAssetInfo, loadAssets, loadValues, groupValues, latest, wealthSeries, breakdown, gainOf, portfolioGain, r2, enrichAssets, valueAt, monthAgoDate, envColor } from '../../lib/wealth.js';
import { KIND_PLURAL, guessEnvelope } from '../../lib/accounts.js';
import { onDataChange } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { eur } from '../../lib/format.js';
import { colorOf, paletteColor } from '../../lib/categories.js';
import { Seg } from '../../components/Filters.js';
import { FilterMenu, Checklist } from '../../components/FilterMenu.js';
import Picto from '../../components/Picto.js';
import Term from '../../components/Term.js';
import VarTag from '../../components/VarTag.js';
import { Tag } from '../../components/Tag.js';
import { AssetPie, WealthChart } from '../../components/Charts.js';
import { exportAssetsCsv } from '../../lib/export.js';
import { confirmAsk } from '../../lib/confirm.js';
import BankIcon from '../../components/BankIcon.js';
import AssetDetail from '../../components/AssetDetail.js';
import AnalyseTab from '../../components/AnalyseTab.js';
import { isoToday as today } from '../../lib/utils.js';
import { AssetModal } from '../../components/patrimoine/AssetModal.js';
import { ImportModal } from '../../components/patrimoine/ImportModal.js';
import { MajTab } from '../../components/patrimoine/MajTab.js';
import { SimuTab } from '../../components/patrimoine/SimuTab.js';

'use client';

const DownloadIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M4 20h16" /></svg>;

const TABS = [['vue', 'Patrimoine'], ['analyse', 'Analyse'], ['maj', 'Mise à jour'], ['simu', 'Simulateur']];
const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const sgn = (n) => (n >= 0 ? '+' : '') + eur(n);

export default function Patrimoine() {
  const [tab, setTab] = useState('vue');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');

  const reload = useCallback(async () => {
    try {
      const [assets, values, accounts, balances] = await Promise.all([loadAssets(), loadValues(), loadAccounts(), loadBalances()]);
      const info = await loadAssetInfo().catch(() => ({})); // table facultative (v12)
      setD({ assets: enrichAssets(assets, accounts), values, accounts, balances, info }); setErr('');
    } catch (e) {
      setErr(/relation|does not exist/i.test(e.message || '') && /assets|asset_values/.test(e.message || '') ? 'Tables absentes : exécute supabase/003_placements.sql dans Supabase.' : friendly(e));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => onDataChange(reload), [reload]);

  const g = useMemo(() => (d ? groupValues(d.values) : {}), [d]);
  const lat = useMemo(() => latest(g), [g]);

  if (err) return <><h1><Picto name="pat" />Patrimoine</h1><p className="err">{err}</p></>;
  if (!d) return <><h1><Picto name="pat" />Patrimoine</h1><p className="muted">Chargement…</p></>;
  return (
    <>
      <h1><Picto name="pat" />Patrimoine</h1>
      <Seg value={tab} onChange={setTab} options={TABS} />
      <div style={{ marginTop: 16 }}>
        {tab === 'vue' && <VueTab d={d} g={g} lat={lat} reload={reload} />}
        {tab === 'analyse' && <AnalyseTab d={d} g={g} lat={lat} reload={reload} />}
        {tab === 'maj' && <MajTab d={d} lat={lat} reload={reload} />}
        {tab === 'simu' && <SimuTab d={d} lat={lat} />}
      </div>
    </>
  );
}

function VueTab({ d, g, lat, reload }) {
  const [range, setRange] = useState('ALL');
  const [by, setBy] = useState('asset');
  const [flt, setFlt] = useState({ kinds: [], banks: [], envs: [], classes: [] });
  const [group, setGroup] = useState(true);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ key: 'value', dir: 'desc' });
  const [closed, setClosed] = useState({});
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // Cours automatiques (Yahoo Finance) pour les actifs ayant une quantité et un ISIN ou un ticker.
  async function refreshPrices() {
    setRefreshing(true); setMsg('');
    try {
      const { data } = await getSupabase().auth.getSession();
      const res = await fetch('/api/prices/refresh?info=1', { method: 'POST', headers: { Authorization: `Bearer ${data.session ? data.session.access_token : ''}` } });
      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      const j = await res.json();
      const extra = [...(j.skipped || []), ...(j.errors || [])];
      setMsg(`${j.updated} cours mis à jour${j.infos ? `, ${j.infos} résumé${j.infos > 1 ? 's' : ''} de fonds` : ''}.${extra.length ? ` ${extra.slice(0, 3).join(' · ')}${extra.length > 3 ? ` … (+${extra.length - 3})` : ''}` : ''}`);
      reload();
    } catch (e) { setMsg(friendly(e)); } finally { setRefreshing(false); }
  }
  const { assets } = d;
  const ago = monthAgoDate(today());
  const exportView = (list, label) => { const n = exportAssetsCsv(list, lat, label); setMsg(`${n} ligne${n > 1 ? 's' : ''} exportée${n > 1 ? 's' : ''} en CSV.`); };

  const total = r2(assets.reduce((s, a) => s + (lat[a.id] ? lat[a.id].value : 0), 0));
  const series = useMemo(() => wealthSeries(assets, g, range), [assets, g, range]);
  const first = series[0], last = series[series.length - 1];
  const diff = series.length > 1 ? r2(last.total - first.total) : 0;
  const dpct = series.length > 1 && first.total ? (diff / first.total) * 100 : null;

  const slices = useMemo(
    () => breakdown(assets, lat, by).map((r, i) => ({ ...r, color: by === 'class' ? colorOf(r.name) : paletteColor(i) })),
    [assets, lat, by]
  );

  const rows = useMemo(() => assets.map((a) => {
    const v = lat[a.id] ? lat[a.id].value : 0;
    const prev = valueAt(g[a.id], ago);
    return { a, v, pct: total ? (v / total) * 100 : 0, gain: gainOf(a, v), prev, var1: prev !== null && prev > 0 ? { abs: r2(v - prev), pct: ((v - prev) / prev) * 100 } : null };
  }), [assets, lat, g, ago, total]);

  const shown = useMemo(() => {
    const nq = q.trim().toLowerCase();
    const f = rows.filter(({ a }) =>
      (!flt.kinds.length || flt.kinds.includes(a.kind)) && (!flt.banks.length || flt.banks.includes(a.bank || 'Sans banque')) &&
      (!flt.envs.length || flt.envs.includes(a.envelope)) && (!flt.classes.length || flt.classes.includes(a.asset_class)) &&
      (!nq || `${a.name} ${a.accountName} ${a.envelope} ${a.bank}`.toLowerCase().includes(nq)));
    const val = { name: (r) => r.a.name.toLowerCase(), value: (r) => r.v, gain: (r) => (r.gain ? r.gain.abs : -Infinity), var: (r) => (r.var1 ? r.var1.abs : -Infinity) }[sort.key];
    return f.sort((x, y) => {
      const a = val(x), b = val(y);
      const c = typeof a === 'string' ? a.localeCompare(b) : a - b;
      return sort.dir === 'asc' ? c : -c;
    });
  }, [rows, flt, q, sort]);

  const sumRows = (list) => {
    const v = list.reduce((s, r) => s + r.v, 0);
    const gain = portfolioGain(list.map((r) => r.a), Object.fromEntries(list.map((r) => [r.a.id, { value: r.v }])));
    const withPrev = list.filter((r) => r.prev !== null && r.prev > 0);
    const pBase = withPrev.reduce((s, r) => s + r.prev, 0);
    const pDiff = withPrev.reduce((s, r) => s + (r.v - r.prev), 0);
    return { v, gain, var1: pBase > 0 ? { abs: r2(pDiff), pct: (pDiff / pBase) * 100 } : null };
  };

  const kinds = group ? KINDS.map((k) => ({ k, items: shown.filter((r) => r.a.kind === k) })).filter((x) => x.items.length) : [];
  const banks = [...new Set(assets.map((a) => a.bank || 'Sans banque'))].sort();
  const envs = [...new Set(assets.map((a) => a.envelope))].sort();
  const sumOf = (list) => (list.length === 0 ? '' : list.length === 1 ? list[0] : `${list.length}`);
  const setF = (p) => setFlt((f) => ({ ...f, ...p }));
  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));
  const arrow = (key) => (sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ' ↕');

  const legacy = assets.filter((a) => !a.account_id);
  async function autoLink() {
    setMsg('');
    try {
      const sb = getSupabase();
      const by2 = new Map();
      for (const a of legacy) {
        const key = `${a.holder || 'Compte sans nom'}|${a.account_kind || 'Investissement'}`;
        if (!by2.has(key)) by2.set(key, []);
        by2.get(key).push(a.id);
      }
      for (const [key, ids] of by2) {
        const [holder, kind] = key.split('|');
        const r = await sb.from('accounts').insert({ name: holder, bank: 'À préciser', envelope: guessEnvelope(holder, kind), account_kind: kind, shared: false }).select('id').single();
        if (r.error) throw r.error;
        const u = await sb.from('assets').update({ account_id: r.data.id }).in('id', ids);
        if (u.error) throw u.error;
      }
      setMsg(`${by2.size} compte(s) créé(s). Précise leur banque et leur enveloppe dans Réglages › Comptes.`);
      reload();
    } catch (e) { setMsg(friendly(e)); }
  }

  async function delAsset(a) {
    if (!(await confirmAsk({ title: 'Supprimer l’actif', message: `Supprimer « ${a.name} » et tout son historique ? Cette action est définitive.`, requireText: a.name }))) return;
    const { error } = await getSupabase().from('assets').delete().eq('id', a.id);
    if (error) return setMsg(friendly(error));
    reload();
  }

  const renderRow = (r) => (
    <div className="arow clickable" key={r.a.id} onClick={() => setModal({ type: 'detail', asset: r.a })}>
      <span className="a-name">
        <span className="avatar" style={{ '--c': colorOf(r.a.asset_class) }}>{initials(r.a.name)}</span>
        <span className="nmwrap">
          <span className="nm" title={r.a.name}>{r.a.name}</span>
          {(r.a.isin || r.a.ticker) && <span className="a-sub">{[r.a.isin, r.a.ticker].filter(Boolean).join(' · ')}</span>}
        </span>
      </span>
      <span className="a-acct"><BankIcon bank={r.a.bank} size={18} /><Tag name={r.a.envelope} color={envColor(r.a.envelope)} /></span>
      <span className="a-pct">{r.pct.toFixed(2).replace('.', ',')} %</span>
      <span className="a-val">{eur(r.v)}</span>
      <span className="a-gain">
        {r.gain ? <><span className={r.gain.abs < 0 ? 'neg' : 'pos'}>{sgn(r.gain.abs)}</span><VarTag pct={r.gain.pct} /></> : <span className="muted">–</span>}
      </span>
      <span className="a-var">{r.var1 ? <VarTag pct={r.var1.pct} /> : <span className="muted">–</span>}</span>
      <span className="a-menu" onClick={(e) => e.stopPropagation()}>
        <FilterMenu className="rowmenu" align="right" label="⋯">
          <button className="btn ghost sm" onClick={() => setModal({ type: 'asset', asset: r.a })}>Modifier</button>
          <button className="btn danger sm" onClick={() => delAsset(r.a)}>Suppr.</button>
        </FilterMenu>
      </span>
    </div>
  );

  if (!assets.length) {
    return (
      <>
        {msg && <div className="warn">{msg}</div>}
        <p>Aucun actif pour le moment. Crée d’abord un compte dans Réglages (banque, enveloppe), puis ajoute tes actifs.</p>
        <div className="form">
          <button className="btn" onClick={() => setModal({ type: 'asset', asset: null })}>+ Ajouter un actif</button>
          <button className="btn ghost" onClick={() => setModal({ type: 'import' })}>Importer un portefeuille</button>
        </div>
        {modal && <Modals modal={modal} d={d} g={g} lat={lat} close={() => setModal(null)} reload={reload} done={(m) => { setModal(null); if (typeof m === 'string') setMsg(m); reload(); }} />}
      </>
    );
  }

  return (
    <>
      {msg && <div className="warn">{msg}</div>}
      {legacy.length > 0 && (
        <div className="warn">
          {legacy.length} actif{legacy.length > 1 ? 's' : ''} sans compte lié (ancien format). <button className="btn ghost sm" onClick={autoLink}>Créer les comptes à partir des enveloppes</button>
        </div>
      )}

      <div className="patgrid">
        <div className="card">
          <div className="bigtotal">{eur(total)}</div>
          <div className="vline">
            <span className={diff < 0 ? 'neg' : 'pos'}>{sgn(diff)}</span>
            <VarTag pct={dpct} />
            <span className="muted">{range === 'ALL' ? 'Variation depuis le début' : 'Variation sur la période'}</span>
          </div>
          <div style={{ marginTop: 10 }}><WealthChart data={series} long={['ALL', '1A', 'YTD', '6M'].includes(range)} /></div>
          <Seg value={range} onChange={setRange} options={RANGES} />
        </div>
        <div className="card">
          <div className="cardhead">
            <b>Actifs</b>
            <select value={by} onChange={(e) => setBy(e.target.value)} aria-label="Répartition par">
              <option value="asset">Par actif</option>
              <option value="account">Par compte</option>
              <option value="bank">Par banque</option>
              <option value="holder">Par enveloppe</option>
              <option value="kind">Par type de compte</option>
              <option value="class">Par classe d’actifs</option>
              <option value="type">Par type d’actif</option>
            </select>
          </div>
          <AssetPie data={slices} total={total} />
        </div>
      </div>

      <div className="card" style={{ marginTop: 16, padding: 0 }}>
        <div style={{ padding: '16px 16px 0' }}>
          <div className="cardhead">
            <b>Mes actifs</b>
            <span className="form">
              <button className="btn" onClick={() => setModal({ type: 'asset', asset: null })}>+ Ajouter</button>
              <button className="btn ghost" onClick={() => setModal({ type: 'import' })}>Importer</button>
              <button className="btn ghost" disabled={refreshing} onClick={refreshPrices}>{refreshing ? 'Actualisation…' : 'Actualiser les cours'}</button>
              <FilterMenu className="rowmenu" align="right" label={<span title="Exporter en CSV" aria-label="Exporter en CSV" style={{ display: 'inline-flex' }}><DownloadIcon /></span>}>
                <button className="btn ghost sm" onClick={() => exportView(shown, 'patrimoine-vue')}>Vue affichée ({shown.length})</button>
                <button className="btn ghost sm" onClick={() => exportView(rows, 'patrimoine')}>Tous les actifs ({rows.length})</button>
              </FilterMenu>
            </span>
          </div>
          <div className="toolbar">
            <FilterMenu className="dash" label="+ Type de compte" summary={sumOf(flt.kinds)} active={flt.kinds.length > 0}>
              <Checklist options={KINDS.map((k) => ({ value: k, label: k }))} value={flt.kinds} onChange={(v) => setF({ kinds: v })} />
            </FilterMenu>
            <FilterMenu className="dash" label="+ Banque" summary={sumOf(flt.banks)} active={flt.banks.length > 0}>
              <Checklist options={banks.map((b) => ({ value: b, label: b }))} value={flt.banks} onChange={(v) => setF({ banks: v })} />
            </FilterMenu>
            <FilterMenu className="dash" label="+ Enveloppe" summary={sumOf(flt.envs)} active={flt.envs.length > 0}>
              <Checklist options={envs.map((e) => ({ value: e, label: e }))} value={flt.envs} onChange={(v) => setF({ envs: v })} />
            </FilterMenu>
            <FilterMenu className="dash" label="+ Classe" summary={sumOf(flt.classes)} active={flt.classes.length > 0}>
              <Checklist options={CLASSES.map((c) => ({ value: c, label: c }))} value={flt.classes} onChange={(v) => setF({ classes: v })} />
            </FilterMenu>
            <span className="grow" />
            <span className="switchrow">Grouper par type de compte
              <button className={'switch' + (group ? ' on' : '')} role="switch" aria-checked={group} aria-label="Grouper par type de compte" onClick={() => setGroup((x) => !x)} />
            </span>
            <input type="search" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>

        <div className="atable" style={{ border: 0, borderRadius: 0 }}>
          <div className="ahead">
            <span><button className="sortbtn" onClick={() => toggleSort('name')}>Nom{arrow('name')}</button></span>
            <span><Term k="enveloppe">Enveloppe</Term></span>
            <span><Term k="repartition">Répartition</Term></span>
            <span><button className="sortbtn" onClick={() => toggleSort('value')}>Valeur{arrow('value')}</button></span>
            <span><button className="sortbtn" onClick={() => toggleSort('gain')}><Term k="plusvalue" right>+/- value</Term>{arrow('gain')}</button></span>
            <span><button className="sortbtn" onClick={() => toggleSort('var')}><Term k="variation" right>Var. M-1</Term>{arrow('var')}</button></span>
            <span />
          </div>
          {shown.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>Aucun actif avec ces filtres.</p>}
          {group
            ? kinds.map(({ k, items }) => {
              const t = sumRows(items);
              return (
                <div key={k}>
                  <button className="agroup" onClick={() => setClosed((c) => ({ ...c, [k]: !c[k] }))}>
                    <span className="a-name"><span className={'chev' + (closed[k] ? '' : ' open')}>›</span><span className="nm">{KIND_PLURAL[k]}</span><span className="count">{items.length} actif{items.length > 1 ? 's' : ''}</span></span>
                    <span className="a-acct" />
                    <span className="a-pct">{total ? ((t.v / total) * 100).toFixed(2).replace('.', ',') : '0'} %</span>
                    <span className="a-val">{eur(t.v)}</span>
                    <span className="a-gain">{t.gain ? <><span className={t.gain.abs < 0 ? 'neg' : 'pos'}>{sgn(t.gain.abs)}</span><VarTag pct={t.gain.pct} /></> : null}</span>
                    <span className="a-var">{t.var1 ? <VarTag pct={t.var1.pct} /> : null}</span>
                    <span className="a-menu" />
                  </button>
                  {!closed[k] && items.map(renderRow)}
                </div>
              );
            })
            : shown.map(renderRow)}
        </div>
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        <Term k="plusvalue">+/- value</Term> = valeur − montant investi (renseigné à l’ajout de l’actif). Entre deux relevés, la dernière valeur connue est reportée.
      </p>

      {modal && <Modals modal={modal} d={d} g={g} lat={lat} close={() => setModal(null)} reload={reload} done={(m) => { setModal(null); if (typeof m === 'string') setMsg(m); reload(); }} />}
    </>
  );
}

function Modals({ modal, d, g, lat, close, done, reload }) {
  const perso = d.accounts.filter((a) => !a.shared);
  if (modal.type === 'asset') return <AssetModal asset={modal.asset} accounts={perso} latest={modal.asset ? lat[modal.asset.id] : null} onClose={close} onSaved={done} />;
  if (modal.type === 'detail') return <AssetDetail asset={modal.asset} assets={d.assets} g={g} info={d.info || {}} onClose={close} onChange={reload} />;
  return <ImportModal accounts={perso} assets={d.assets} lat={lat} onClose={close} onDone={done} />;
}
