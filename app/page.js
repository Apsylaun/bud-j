'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { loadAccounts, loadTransactions, loadBalanceHistory } from '../lib/data.js';
import { summarize, totals, agg, byMonth, pivot, sankey, seriesByCategory, inScope } from '../lib/analytics.js';
import { UNCATEGORIZED, categoryList, colorOf, registerExtraColors, groupOf, sortedCategories } from '../lib/categories.js';
import { cacheGet, cacheSet } from '../lib/cache.js';
import { loadGaps } from '../lib/reconcile.js';
import BankIcon from '../components/BankIcon.js';
import CategoryDetail from '../components/CategoryDetail.js';
import { FilterMenu, Checklist } from '../components/FilterMenu.js';
import { eur, resolvePeriod, monthLabel, dateFr } from '../lib/format.js';
import { PeriodPicker, Seg } from '../components/Filters.js';
import { useUser } from '../components/User.js';
import Term from '../components/Term.js';
import Picto from '../components/Picto.js';
import { Tag } from '../components/Tag.js';
import { CategoryPie, FlowSankey, TrendLines, PivotTable } from '../components/Charts.js';
import { loadPots, loadEntries, loadPotMonths, fundedByTx, allocBreakdown, lastMonths, buildTree, ownBalances, potLabel } from '../lib/pots.js';
import { loadAssets, loadValues, groupValues, totalAt, accountValue, monthAgoDate, fmtPct, r2 } from '../lib/wealth.js';

const SCOPES = [['perso', 'Perso', 'perso'], ['commun', 'Commun', 'commun'], ['consolide', 'Consolidé', 'conso']];
const SCOPE_CLS = { perso: 'perso', commun: 'commun', consolide: 'conso' };
const SCOPE_LABEL = { perso: 'Perso', commun: 'Commun', consolide: 'Consolidé' };
const HINTS = {
  perso: 'Tes comptes personnels. Les virements vers le compte commun comptent comme des dépenses.',
  commun: 'Compte commun. Les virements reçus comptent comme des revenus.',
  consolide: 'Perso + commun. Les virements vers le commun sont exclus pour éviter le double compte.',
};
const TABS = [['repartition', 'Répartition'], ['flux', 'Flux'], ['evolution', 'Évolution'], ['tableau', 'Tableau']];
const STATUS = { 'En cours': '#8DB4EA', 'À faire': '#F4B183', 'Fait': '#7FCBA5' };

// Variation affichée sous forme de tag (▲ / ▼).
function VarTag({ diff, base }) {
  if (diff === null || diff === undefined) return null;
  const pct = base ? (diff / base) * 100 : null;
  return <span className={'vtag' + (diff < 0 ? ' neg' : '')}>{diff < 0 ? '▼' : '▲'} {pct !== null ? fmtPct(Math.abs(pct)).replace('+', '') : eur(Math.abs(diff))}</span>;
}

export default function Dashboard() {
  const { name } = useUser();
  const [accounts, setAccounts] = useState([]);
  const [txs, setTxs] = useState([]);
  const [recent, setRecent] = useState([]);
  const [wealth, setWealth] = useState(null);
  const [period, setPeriod] = useState({ preset: '3m' });
  const [scope, setScope] = useState('perso');
  const [cats, setCats] = useState([]);
  const [gaps, setGaps] = useState(() => (cacheGet('gaps') || []));
  useEffect(() => { loadGaps().then((g) => { cacheSet('gaps', g); setGaps(g); }).catch(() => {}); }, []);
  const [tab, setTab] = useState('repartition');
  const [by, setBy] = useState('cat'); // 'cat' | 'group' : répartition, évolution et tableau
  const [evoSel, setEvoSel] = useState([]);
  const [evoMode, setEvoMode] = useState('global'); // 'global' | 'cat' | 'group'
  const [detail, setDetail] = useState(null);
  const [pd, setPd] = useState({ pots: [], entries: [], months: [] });
  const [excl, setExcl] = useState(false);
  const [accOpen, setAccOpen] = useState(false);
  useEffect(() => { try { if (localStorage.getItem('budj.accOpen') === '1') setAccOpen(true); } catch (e) { /* fermé par défaut */ } }, []);
  const [state, setState] = useState({ loading: true, error: null });

  // Puces triées A→Z : catégories normales, séparateur, catégories liées à un pot.
  const chipCats = (list) => list.filter((c) => c.kind === 'expense' || c.kind === 'transfer_commun').map((c) => c.name);
  const sc = sortedCategories();
  const normalChips = chipCats(sc.normal), potChips = chipCats(sc.pots);

  // Blocs de synthèse (indépendants de la période d'analyse)
  useEffect(() => {
    let off = false;
    const d0 = new Date();
    const from = new Date(Date.UTC(d0.getFullYear(), d0.getMonth() - 2, 1)).toISOString().slice(0, 10);
    const c = cacheGet('dash:recent');
    if (c) { setRecent(c.r); setWealth(c.w); }
    Promise.all([
      loadTransactions({ from, select: 'date,category' }).catch(() => []),
      Promise.all([loadAssets(), loadValues(), loadBalanceHistory()]).catch(() => null),
    ]).then(([r, w]) => {
      if (off) return;
      const ww = w ? { assets: w[0], values: w[1], hist: w[2] } : null;
      cacheSet('dash:recent', { r, w: ww });
      setRecent(r); setWealth(ww);
    });
    return () => { off = true; };
  }, []);

  const range = resolvePeriod(period);
  useEffect(() => {
    let off = false;
    const ck = `dash:${range.from}:${range.to}`, c = cacheGet(ck);
    if (c) { setAccounts(c.a); setTxs(c.t); setPd(c.pd); setState({ loading: false, error: null }); } else setState({ loading: true, error: null });
    Promise.all([
      loadAccounts(),
      loadTransactions({ ...range, select: 'id,account_id,date,label,amount,category' }),
      Promise.all([loadPots(), loadEntries(), loadPotMonths()]).catch(() => [[], [], []]),
    ])
      .then(([a, t, p]) => { if (!off) { registerExtraColors(Object.fromEntries(p[0].filter((x) => x.color).map((x) => [x.name, x.color]))); const pdn = { pots: p[0], entries: p[1], months: p[2] }; cacheSet(ck, { a, t, pd: pdn }); setAccounts(a); setTxs(t); setPd(pdn); setState({ loading: false, error: null }); } })
      .catch((e) => { if (!off) setState({ loading: false, error: e.message }); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to]);

  const byId = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  const funded = useMemo(() => (excl ? fundedByTx(pd.entries) : null), [excl, pd.entries]);
  const allRows = useMemo(() => summarize(txs, byId, scope, null, funded), [txs, byId, scope, funded]);
  const rows = useMemo(() => summarize(txs, byId, scope, new Set(cats), funded), [txs, byId, scope, cats, funded]);
  const alloc = useMemo(
    () => (scope === 'perso' && excl ? allocBreakdown([...new Set(allRows.map((r) => r.month))], pd.months, pd.entries, pd.pots) : null),
    [scope, excl, allRows, pd]
  );
  const kpi = totals(allRows);
  const todo = txs.filter((t) => !t.category && byId[t.account_id] && inScope(byId[t.account_id], scope)).length;
  const toggle = (c) => setCats((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  // Vue par groupe : les dépenses sont regroupées sous le groupe de leur catégorie (sinon sous leur propre nom).
  const viewRows = useMemo(() => (by === 'group' ? rows.map((r) => (r.kind === 'expense' ? { ...r, category: groupOf(r.category) || r.category } : r)) : rows), [rows, by]);
  const txById = useMemo(() => Object.fromEntries(txs.map((t) => [t.id, t])), [txs]);
  const periodLabel = range.from && range.to ? `${dateFr(range.from)} – ${dateFr(range.to)}` : 'période choisie';
  // Un nom peut être un groupe (→ toutes ses catégories) ou une catégorie.
  function openDetail(name) {
    const members = [...new Set(rows.filter((r) => r.kind === 'expense' && groupOf(r.category) === name).map((r) => r.category))];
    if (members.length) setDetail({ title: name, isGroup: true, cats: members });
    else if (rows.some((r) => r.kind === 'expense' && r.category === name)) setDetail({ title: name, isGroup: false, cats: [name] });
  }
  const evoRows = useMemo(() => (evoMode === 'group' ? rows.map((r) => (r.kind === 'expense' ? { ...r, category: groupOf(r.category) || r.category } : r)) : rows), [rows, evoMode]);
  const evo = useMemo(() => seriesByCategory(evoRows), [evoRows]);
  const evoTotals = useMemo(() => Object.fromEntries(evo.cats.map((c) => [c, evo.data.reduce((s, d) => s + (d[c] || 0), 0)])), [evo]);
  const evoNames = useMemo(() => [...evo.cats].sort((a, b) => evoTotals[b] - evoTotals[a]), [evo, evoTotals]);
  const evoShown = evoSel.length ? evoSel.filter((c) => evo.cats.includes(c)) : evoNames.slice(0, 6);

  const trend = useMemo(() => {
    if (evoMode !== 'global') {
      return { data: evo.data, series: evoShown.map((c) => ({ key: c, label: c, color: colorOf(c) })) };
    }
    return {
      data: byMonth(allRows),
      series: [
        { key: 'income', label: 'Revenus', color: '#6FC59A' },
        { key: 'expense', label: 'Dépenses', color: '#EE8C85' },
        { key: 'net', label: 'Solde', color: '#9AB3C9', dash: '5 4' },
      ],
    };
  }, [allRows, evoMode, evo, evoShown]);

  // ----- blocs -----
  const today = new Date().toISOString().slice(0, 10);
  const ago = monthAgoDate();
  const g = useMemo(() => (wealth ? groupValues(wealth.values) : {}), [wealth]);
  const wTotal = wealth ? totalAt(wealth.assets, g, today) : 0;
  const wBefore = wealth ? totalAt(wealth.assets, g, ago) : 0;
  const wDiff = wealth && wBefore > 0 ? r2(wTotal - wBefore) : null;

  const monthRows = lastMonths(3).map((m, i) => {
    const list = recent.filter((t) => t.date.startsWith(m));
    const nTodo = list.filter((t) => !t.category).length;
    let status = 'Fait', note = `${list.length} opération${list.length > 1 ? 's' : ''}`;
    if (i === 0) status = 'En cours';
    else if (list.length === 0) { status = 'À faire'; note = 'rien d’importé'; }
    else if (nTodo > 0) { status = 'À faire'; note = `${nTodo} à catégoriser`; }
    // Écart entre les opérations importées et les soldes de la banque (import manquant, doublon…).
    const g = i > 0 ? gaps.filter((x) => x.month === m) : [];
    if (g.length) {
      const tot = g.reduce((s, x) => s + x.gap, 0);
      const txt = `écart de ${eur(Math.abs(tot), 2)} avec la banque`;
      note = status === 'À faire' ? `${note} · ${txt}` : txt;
      status = 'À faire';
    }
    return { m, status, note };
  });

  // Bandeau « À faire » : ce qui demande une action maintenant.
  const prevM = lastMonths(2)[1];
  const todos = [];
  const recentTodo = recent.filter((t) => !t.category).length;
  if (recentTodo > 0) todos.push({ k: 'cat', text: `${recentTodo} opération${recentTodo > 1 ? 's' : ''} à catégoriser (3 derniers mois)`, href: '/transactions?todo=1', cta: 'Catégoriser' });
  const prevList = recent.filter((t) => t.date.startsWith(prevM));
  if (recent.length > 0 && prevList.length === 0) todos.push({ k: 'imp', text: `Aucune opération importée pour ${monthLabel(prevM)}`, href: '/transactions', cta: 'Importer' });
  if (pd.pots.length > 0 && prevList.length > 0 && !pd.months.some((x) => x.month === prevM && x.closed)) todos.push({ k: 'close', text: `${monthLabel(prevM)} n’est pas clôturé`, href: '/pots', cta: 'Répartir' });
  if (wealth && wealth.assets.length > 0 && wealth.values.length > 0) {
    const lastV = wealth.values.reduce((m, v) => (v.date > m ? v.date : m), '');
    const days = lastV ? Math.floor((Date.now() - Date.parse(`${lastV}T00:00:00Z`)) / 86400000) : 0;
    if (days > 30) todos.push({ k: 'wealth', text: `Patrimoine non mis à jour depuis ${days} jours`, href: '/patrimoine', cta: 'Mettre à jour' });
  }

  const potTree = useMemo(() => buildTree(pd.pots, ownBalances(pd.entries)), [pd]);
  const nextGoal = useMemo(() => {
    const c = [];
    for (const m of potTree) {
      if (m.target_date && m.target_date >= today) c.push({ pot: m, bal: m.total, parent: null });
      for (const k of m.kids) if (k.target_date && k.target_date >= today) c.push({ pot: k, bal: k.balance, parent: m });
    }
    c.sort((a, b) => a.pot.target_date.localeCompare(b.pot.target_date));
    return c[0] || null;
  }, [potTree, today]);

  return (
    <>
      <h1><Picto name="dash" />Tableau de bord{name ? ` ${name}` : ''}</h1>
      {todos.length > 0 && (
        <div className="todobox" role="status">
          <b>À faire</b>
          {todos.map((t) => <div key={t.k}><span>{t.text}</span><Link href={t.href}>{t.cta}</Link></div>)}
        </div>
      )}

      <details className="tcard" open={accOpen} onToggle={(e) => { setAccOpen(e.currentTarget.open); try { localStorage.setItem('budj.accOpen', e.currentTarget.open ? '1' : '0'); } catch (err) { /* stockage indisponible */ } }}>
        <summary>Mes comptes · variation M-1</summary>
        {accounts.length === 0 && !state.loading && <p className="muted" style={{ margin: '0 0 8px' }}>Aucun compte. <Link href="/reglages">Crée un compte</Link>, puis importe tes opérations depuis <Link href="/transactions">Opérations</Link>.</p>}
        {accounts.map((a) => {
          const v = wealth ? accountValue(a, wealth.assets, g, wealth.hist, today) : null;
          const b = wealth ? accountValue(a, wealth.assets, g, wealth.hist, ago) : null;
          return (
            <Link href="/patrimoine" key={a.id} className="accrow" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span>{a.name}<span className="meta" style={{ display: 'block' }}><span className={'scopepill ' + (a.shared ? 'commun' : 'perso')}>{a.shared ? 'Commun' : 'Perso'}</span><BankIcon bank={a.bank} size={16} /> {a.bank}{a.envelope ? ` · ${a.envelope}` : ''}</span></span>
              <span className="right">
                {v === null ? <span className="muted">–</span> : eur(v)}{' '}
                {v !== null && b !== null && b !== 0 && <VarTag diff={r2(v - b)} base={b} />}
              </span>
            </Link>
          );
        })}
        {accounts.length > 0 && <p className="hint" style={{ margin: '8px 0 0' }}>Soldes : actifs liés au compte ou dernier solde importé. <Term k="variation">Variation M-1</Term> = écart avec il y a un mois.</p>}
      </details>

      <div className="dashgrid">
        <Link href="/transactions" className="dcard sec-ops">
          <h2>Opérations</h2>
          {monthRows.map((r) => (
            <div className="mrow" key={r.m}>
              <span>{monthLabel(r.m)}<small>{r.note}</small></span>
              <Tag color={STATUS[r.status]}>{r.status}</Tag>
            </div>
          ))}
        </Link>

        <Link href="/pots" className="dcard sec-pots">
          <h2>Mes pots</h2>
          {potTree.length === 0 ? <p className="muted" style={{ margin: 0 }}>Aucun pot pour le moment.</p> : (
            <>
              <div className="big">{eur(potTree.reduce((sum, m) => sum + m.total, 0))}</div>
              {potTree.slice(0, 6).map((m) => (
                <div className="mrow" key={m.id}>
                  <span><i className="dot" style={{ background: m.color }} /> {potLabel(m)}</span>
                  <b className="stat" style={{ fontWeight: 500 }}>{eur(m.total)}</b>
                </div>
              ))}
              {potTree.length > 6 && <small className="muted">+ {potTree.length - 6} autre{potTree.length - 6 > 1 ? 's' : ''}</small>}
            </>
          )}
          {nextGoal && (
            <>
              <hr />
              <div className="muted" style={{ fontSize: 12 }}>Prochain objectif</div>
              <div style={{ fontWeight: 600 }}>{nextGoal.pot.emoji ? `${nextGoal.pot.emoji} ` : ''}{nextGoal.pot.name}{nextGoal.parent ? <span className="muted" style={{ fontWeight: 400 }}> · {nextGoal.parent.name}</span> : null}</div>
              <div className="track2" style={{ marginTop: 6 }}><span style={{ width: `${nextGoal.pot.target ? Math.max(0, Math.min(100, (nextGoal.bal / nextGoal.pot.target) * 100)) : 0}%`, background: nextGoal.pot.color }} /></div>
              <small className="muted">
                {eur(nextGoal.bal)}{nextGoal.pot.target ? ` sur ${eur(nextGoal.pot.target)}` : ''} · avant {monthLabel(nextGoal.pot.target_date.slice(0, 7))}
              </small>
            </>
          )}
        </Link>

        <Link href="/patrimoine" className="dcard sec-pat">
          <h2>Patrimoine</h2>
          {wealth ? (
            <>
              <div className="big">{eur(wTotal)}</div>
              <div className="vline">
                {wDiff === null ? <span className="muted">Pas encore de relevé il y a un mois</span> : (
                  <>
                    <span className={wDiff < 0 ? 'neg' : 'pos'}>{wDiff >= 0 ? '+' : ''}{eur(wDiff)}</span>
                    <VarTag diff={wDiff} base={wBefore} />
                    <span className="muted">M-1</span>
                  </>
                )}
              </div>
            </>
          ) : <p className="muted" style={{ margin: 0 }}>Patrimoine indisponible : base à mettre à jour (supabase/008_update.sql).</p>}
        </Link>
      </div>

      <div className="sec-ops">
      <h2 style={{ marginTop: 34 }}>Analyse des dépenses</h2>
      <div className="bar">
        <Seg value={scope} onChange={setScope} options={SCOPES} />
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      <p className="hint"><span className={'scopepill ' + SCOPE_CLS[scope]}>{SCOPE_LABEL[scope]}</span>{scope === 'consolide' ? <><Term k="consolide">Consolidé</Term> : perso + commun, virements vers le commun exclus.</> : HINTS[scope]}</p>

      {state.error && <p className="err">{state.error}</p>}
      <div className="strip">
        <div><span>Revenus</span><b>{eur(kpi.income)}</b></div>
        <div><span>Dépenses</span><b>{eur(kpi.expense)}</b></div>
        <div><span><Term k="solde">Solde</Term></span><b className={kpi.net < 0 ? 'neg' : 'pos'}>{eur(kpi.net)}</b></div>
      </div>
      {todo > 0 && (
        <div className="warn">{todo} opération{todo > 1 ? 's' : ''} à catégoriser. <Link href="/transactions?todo=1">Catégoriser</Link></div>
      )}

      <div className="fbar" style={{ margin: '0 0 8px' }}>
        <FilterMenu label="Catégories" summary={cats.length === 0 ? '' : cats.length === 1 ? cats[0] : `${cats.length}`} active={cats.length > 0}>
          <Checklist options={[...normalChips, ...(normalChips.length && potChips.length ? [null] : []), ...potChips, UNCATEGORIZED].map((c) => (c === null ? { separator: true } : { value: c, label: c, node: <Tag name={c} color={colorOf(c)} /> }))} value={cats} onChange={setCats} />
        </FilterMenu>
      </div>
      {pd.pots.length > 0 && (
        <label className="check" style={{ margin: '8px 0' }}>
          <input type="checkbox" checked={excl} onChange={(e) => setExcl(e.target.checked)} /> Exclure les dépenses payées par un pot
        </label>
      )}

      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {(tab === 'repartition' || tab === 'tableau') && (
        <div className="seg" role="group" aria-label="Regroupement" style={{ marginBottom: 8 }}>
          <button className={by === 'cat' ? 'on' : ''} onClick={() => { setBy('cat'); setEvoSel([]); }}>Catégories</button>
          <button className={by === 'group' ? 'on' : ''} onClick={() => { setBy('group'); setEvoSel([]); }}>Groupes</button>
        </div>
      )}
      <div className={'panel scope-' + SCOPE_CLS[scope]}>
        {state.loading ? <p className="muted">Chargement…</p> : (
          <>
            {tab === 'repartition' && <CategoryPie data={agg(viewRows, 'expense').filter((d) => d.value > 0)} onSelect={openDetail} />}
            {tab === 'repartition' && <p className="hint">Clique sur une ligne ou une part pour voir les dépenses concernées.</p>}
            {tab === 'flux' && <p className="hint" style={{ marginTop: 0 }}><Term k="flux">Flux</Term> : revenus → groupes de catégories → catégories. Les groupes se règlent dans Réglages.</p>}
            {tab === 'flux' && <FlowSankey data={sankey(rows, alloc, groupOf)} onSelect={openDetail} />}
            {tab === 'flux' && kpi.net < 0 && <p className="hint">Le déficit ({eur(kpi.net)}) est ajouté aux revenus pour équilibrer les flux.</p>}
            {tab === 'flux' && scope === 'perso' && pd.pots.length > 0 && !alloc && (
              <p className="hint">Pour voir l’excédent réparti par pots : coche « Exclure les dépenses payées par un pot » et clôture les mois concernés.</p>
            )}
            {tab === 'evolution' && (
              <div className="seg" role="group" aria-label="Évolution" style={{ marginBottom: 8 }}>
                {[['global', 'Global'], ['cat', 'Catégories'], ['group', 'Groupes']].map(([k, l]) => (
                  <button key={k} className={evoMode === k ? 'on' : ''} onClick={() => { setEvoMode(k); setEvoSel([]); }}>{l}</button>
                ))}
              </div>
            )}
            {tab === 'evolution' && evoMode !== 'global' && evoNames.length > 0 && (
              <div className="fbar" style={{ margin: '0 0 8px' }}>
                <FilterMenu label={evoMode === 'group' ? 'Groupes affichés' : 'Catégories affichées'} summary={evoSel.length ? `${evoSel.length}` : 'Top 6'} active={evoSel.length > 0}>
                  <Checklist options={evoNames.map((c) => ({ value: c, label: c, node: <Tag name={c} color={colorOf(c)} /> }))} value={evoSel} onChange={setEvoSel} />
                </FilterMenu>
              </div>
            )}
            {tab === 'evolution' && <TrendLines data={trend.data} series={trend.series} />}
            {tab === 'tableau' && <PivotTable data={pivot(viewRows)} onSelect={openDetail} />}
          </>
        )}
      </div>

      </div>

      {detail && <CategoryDetail title={detail.title} isGroup={detail.isGroup} cats={detail.cats} rows={rows} txById={txById} accById={byId} periodLabel={periodLabel} onClose={() => setDetail(null)} />}

      <p className="settings-link"><Link href="/reglages" className="btn ghost sm">Réglages</Link></p>
    </>
  );
}
