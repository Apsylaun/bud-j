'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { loadAccounts, loadTransactions, loadRules, reapplyRules, updateRow } from '../../lib/data.js';
import { categoryOptions, categoryList, sortedCategories, CATEGORY_SEP } from '../../lib/categories.js';
import { stripCard } from '../../lib/parsers.js';
import { findDuplicates } from '../../lib/duplicates.js';
import { cacheGet, cacheSet } from '../../lib/cache.js';
import PigBank from '../../components/PigBank.js';
import BankIcon from '../../components/BankIcon.js';
import { suggestPattern, norm } from '../../lib/rules.js';
import { eur, dateFr } from '../../lib/format.js';
import { pushUndo, snapshotOf, onDataChange } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { TagSelect, Tag } from '../../components/Tag.js';
import { FilterMenu, Checklist } from '../../components/FilterMenu.js';
import Modal from '../../components/Modal.js';
import Picto from '../../components/Picto.js';
import ImportPanel from '../../components/ImportPanel.js';
import PotSplit from '../../components/PotSplit.js';
import { loadPots, loadEntries, ownBalances, buildTree, flatNodes, fundedByTx } from '../../lib/pots.js';
import { confirmAsk } from '../../lib/confirm.js';

const PAGE = 100;
const TODO = '__todo__';
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = (n) => String(n).padStart(2, '0');
const today = () => new Date().toISOString().slice(0, 10);
const num = (s) => Number(String(s).replace(',', '.')) || 0;
// Colonnes réordonnables (glisser-déposer des en-têtes), ordre mémorisé sur l'appareil.
const COLS = { date: ['Date', '50px'], year: ['Année', '46px'], label: ['Libellé', 'minmax(0,1fr)'], account: ['Compte', '140px'], category: ['Catégorie', '150px'], amount: ['Montant', '96px'] };
const DEFAULT_ORDER = ['date', 'year', 'label', 'account', 'category', 'amount'];

function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 900px)');
    const f = () => setWide(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide;
}

function useColumnOrder() {
  const [order, setOrder] = useState(DEFAULT_ORDER);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('budj.cols') || 'null');
      if (Array.isArray(saved) && saved.length === DEFAULT_ORDER.length && DEFAULT_ORDER.every((k) => saved.includes(k))) setOrder(saved);
    } catch (e) { /* ordre par défaut */ }
  }, []);
  const save = (o) => {
    setOrder(o);
    try { localStorage.setItem('budj.cols', JSON.stringify(o)); } catch (e) { /* stockage indisponible */ }
  };
  return [order, save];
}

const EMPTY = { years: [], months: [], accounts: [], cats: [], sens: '', min: '', max: '' };

const PlusIcon = () => <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;
const UploadIcon = () => <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 11V2M4.5 5.5 8 2l3.5 3.5M2 10v3.5h12V10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const WarnIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8 15 14H1z" fill="#F2CF7B" stroke="#C79A1E" strokeWidth="1.2" strokeLinejoin="round" /><path d="M8 6v3.8" stroke="#7A5B00" strokeWidth="1.5" strokeLinecap="round" /><circle cx="8" cy="11.7" r=".9" fill="#7A5B00" /></svg>;
const BubbleIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H8l-3 2.5v-2.5H2.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="currentColor" opacity=".9" /></svg>;

// Ce mois, M-1, M-2 (mois civils, heure locale).
function quickMonths() {
  const d = new Date();
  return [0, 1, 2].map((i) => {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    return { y: String(x.getFullYear()), m: pad(x.getMonth() + 1), label: i === 0 ? 'Ce mois' : `M-${i}`, title: `${MONTHS[x.getMonth()]} ${x.getFullYear()}` };
  });
}

// Filtre par défaut : le mois précédent (M-1), celui qu'on importe et catégorise.
function currentMonthFilter() {
  const d = new Date();
  const x = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return { ...EMPTY, years: [String(x.getFullYear())], months: [pad(x.getMonth() + 1)] };
}

// Valeurs par défaut d'une nouvelle opération d'après les filtres actifs (une seule valeur choisie = propriété imposée).
function defaultsFromFilters(f) {
  const d = new Date(), cy = String(d.getFullYear()), cm = pad(d.getMonth() + 1);
  const o = {};
  if (f.years.length === 1 || f.months.length === 1) {
    const y = f.years.length === 1 ? f.years[0] : cy;
    const m = f.months.length === 1 ? f.months[0] : cm;
    o.date = y === cy && m === cm ? today() : `${y}-${m}-01`;
  }
  if (f.accounts.length === 1) o.account = f.accounts[0];
  if (f.cats.length === 1 && f.cats[0] !== TODO) o.category = f.cats[0];
  if (f.sens) o.type = f.sens;
  return o;
}

// Cellule modifiable par double-clic : Entrée valide, Échap annule.
function Editable({ value, display, type = 'text', options, onSave, className = '', title, style }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const cancelled = useRef(false);
  const start = () => { cancelled.current = false; setV(value); setEdit(true); };
  const commit = (nv) => {
    if (cancelled.current) return;
    setEdit(false);
    if (String(nv) !== String(value)) onSave(nv);
  };
  if (!edit) return <span className={className} style={style} title={title} onDoubleClick={start}>{display}</span>;
  const cls = `inl ${className}`;
  if (type === 'select') {
    return (
      <select autoFocus style={style} className={cls} value={v} onChange={(e) => commit(e.target.value)} onBlur={() => setEdit(false)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  const keys = (e) => {
    if (e.key === 'Escape') { cancelled.current = true; setEdit(false); }
    else if (e.key === 'Enter' && !(type === 'textarea' && e.shiftKey)) { e.preventDefault(); commit(v); }
  };
  const common = { autoFocus: true, style, className: cls, value: v, onChange: (e) => setV(e.target.value), onBlur: () => commit(v), onKeyDown: keys };
  if (type === 'textarea') return <textarea {...common} rows={Math.min(5, Math.max(2, Math.ceil(v.length / 38)))} />;
  return <input {...common} type={type === 'number' ? 'text' : type} inputMode={type === 'number' ? 'decimal' : undefined} />;
}

// Fenêtre d'ajout / modification d'une opération (commentaire et règle de catégorisation inclus).
// File de catégorisation : une opération à la fois, avec les catégories en gros boutons (adapté au mobile).
function CatQueue({ ids, txs, accounts, onPick, onClose }) {
  const byId = useMemo(() => Object.fromEntries(txs.map((x) => [x.id, x])), [txs]);
  const [i, setI] = useState(0);
  const [rule, setRule] = useState(false);
  const [pattern, setPattern] = useState('');
  const [busy, setBusy] = useState(false);
  const t = byId[ids[i]];
  useEffect(() => { setRule(false); setPattern(t ? suggestPattern(t.label) : ''); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const sc = sortedCategories();
  const acc = t ? accounts.find((a) => a.id === t.account_id) : null;
  async function pick(name) {
    setBusy(true);
    try { await onPick(t, name, rule ? pattern : null); setI((n) => n + 1); } finally { setBusy(false); }
  }
  const btn = (c) => <button key={c.name} type="button" className="catbtn" disabled={busy} onClick={() => pick(c.name)}><Tag name={c.name} color={c.color} /></button>;
  return (
    <Modal title={t ? `Catégoriser · ${i + 1}/${ids.length}` : 'Catégoriser'} onClose={onClose}>
      {!t ? (
        <div className="formgrid flat"><p style={{ margin: 0 }}>Terminé : {ids.length} opération{ids.length > 1 ? 's' : ''} passée{ids.length > 1 ? 's' : ''} en revue.</p><button className="btn" onClick={onClose}>Fermer</button></div>
      ) : (
        <div className="formgrid flat">
          <div className="item">
            <span><b>{stripCard(t.label)}</b><br /><span className="muted">{dateFr(t.date)}{acc ? ` · ${acc.name}` : ''}</span></span>
            <span className={'amt ' + (t.amount < 0 ? 'neg' : 'pos')}>{eur(t.amount, 2)}</span>
          </div>
          <div className="catgrid">
            {sc.normal.map(btn)}
            {sc.normal.length > 0 && sc.pots.length > 0 && <span className="chipsep" aria-hidden="true" />}
            {sc.pots.map(btn)}
          </div>
          <label className="check"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} /> Créer une règle pour les libellés contenant :</label>
          {rule && <input type="text" value={pattern} onChange={(e) => setPattern(e.target.value)} aria-label="Motif de la règle" />}
          <div className="form">
            <button className="btn ghost" disabled={i === 0 || busy} onClick={() => setI(i - 1)}>← Précédent</button>
            <button className="btn ghost" disabled={busy} onClick={() => setI(i + 1)}>Passer →</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function TxModal({ tx, defaults, accounts, onClose, onSaved }) {
  const isNew = !tx;
  const d0 = defaults || {};
  const [f, setF] = useState(() => ({
    date: tx ? tx.date : d0.date || today(),
    label: tx ? tx.label : '',
    type: tx ? (tx.amount >= 0 ? 'in' : 'out') : d0.type || 'out',
    amount: tx ? String(Math.abs(tx.amount)) : '',
    account: tx ? tx.account_id : d0.account || (accounts[0] ? accounts[0].id : ''),
    category: tx ? tx.category || '' : d0.category || '',
    comment: tx ? tx.comment || '' : '',
    rule: false, pattern: '',
  }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));

  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const amount = (f.type === 'out' ? -1 : 1) * Math.abs(num(f.amount));
      if (!amount) throw new Error('Montant invalide.');
      if (!f.account) throw new Error('Choisis un compte.');
      const sb = getSupabase();
      const cat = f.category || null;
      const comment = f.comment.trim() || null;
      const undos = [];
      let label;
      if (isNew) {
        const { data, error } = await sb.from('transactions').insert({
          account_id: f.account, date: f.date, label: f.label.trim(), amount, category: cat, comment,
          cat_source: cat ? 'manual' : null, hash: `manual:${crypto.randomUUID()}`,
        }).select('id').single();
        if (error) throw error;
        undos.push(async () => { const r = await getSupabase().from('transactions').delete().eq('id', data.id); if (r.error) throw r.error; });
        label = 'Ajout d’opération';
      } else {
        const patch = { account_id: f.account, date: f.date, label: f.label.trim(), amount, category: cat, comment };
        if (cat !== (tx.category || null)) patch.cat_source = cat ? 'manual' : null;
        const before = snapshotOf(tx, patch);
        const { error } = await sb.from('transactions').update(patch).eq('id', tx.id);
        if (error) throw error;
        undos.push(() => updateRow('transactions', tx.id, before));
        label = 'Modification d’opération';
      }
      if (f.rule && cat && f.pattern.trim()) {
        const r = await sb.from('rules').insert({ pattern: f.pattern.trim().toLowerCase(), category: cat }).select('id').single();
        if (r.error) throw r.error;
        await reapplyRules(await loadRules());
        undos.push(async () => {
          const d = await getSupabase().from('rules').delete().eq('id', r.data.id);
          if (d.error) throw d.error;
          await reapplyRules(await loadRules());
        });
      }
      pushUndo(label, async () => { for (const u of undos.reverse()) await u(); });
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  async function remove() {
    onSaved('delete');
  }

  return (
    <Modal title={isNew ? 'Nouvelle opération' : 'Modifier l’opération'} onClose={onClose}>
      <form className="formgrid flat" onSubmit={save}>
        <div className="form">
          <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required aria-label="Date" />
          <select value={f.account} onChange={(e) => set({ account: e.target.value })} aria-label="Compte">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.shared ? ' (commun)' : ''}</option>)}
          </select>
        </div>
        <input type="text" placeholder="Libellé" value={f.label} onChange={(e) => set({ label: e.target.value })} required />
        <div className="form">
          <select value={f.type} onChange={(e) => set({ type: e.target.value })} aria-label="Sens">
            <option value="out">Dépense</option>
            <option value="in">Revenu</option>
          </select>
          <input type="text" inputMode="decimal" className="num" placeholder="Montant €" value={f.amount} onChange={(e) => set({ amount: e.target.value })} required aria-label="Montant" />
          <TagSelect value={f.category} onChange={(c) => set({ category: c })} options={categoryOptions()} />
        </div>
        <textarea placeholder="Commentaire (facultatif)" value={f.comment} onChange={(e) => set({ comment: e.target.value })} />
        {f.category && (
          <div className="rulebox">
            <label className="check">
              <input type="checkbox" checked={f.rule}
                onChange={(e) => set({ rule: e.target.checked, pattern: f.pattern || suggestPattern(f.label) })} />
              Appliquer « {f.category} » à tous les libellés contenant un mot-clé
            </label>
            {f.rule && (
              <>
                <input type="text" placeholder="Mot-clé (sans accents ni date)" value={f.pattern} onChange={(e) => set({ pattern: e.target.value })} />
                <span className="hint" style={{ margin: 0 }}>La règle s’applique aux opérations existantes (hors choix manuels) et aux prochains imports.</span>
              </>
            )}
          </div>
        )}
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>{isNew ? 'Ajouter' : 'Enregistrer'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          {!isNew && <button type="button" className="btn danger" onClick={remove}>Suppr.</button>}
        </div>
      </form>
    </Modal>
  );
}

export default function Operations() {
  const c0 = cacheGet('ops');
  const [accounts, setAccounts] = useState(c0 ? c0.accounts : []);
  const [txs, setTxs] = useState(c0 ? c0.txs : []);
  const [flt, setFlt] = useState(currentMonthFilter);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);
  const [potData, setPotData] = useState(c0 ? c0.potData : null);
  const [splitFor, setSplitFor] = useState(null);
  const [noteFor, setNoteFor] = useState(null);
  const [modal, setModal] = useState(null); // 'new' | transaction | null
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [veil, setVeil] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [batch, setBatch] = useState({ prop: 'category', value: '' });
  const [busyBatch, setBusyBatch] = useState(false);
  const [state, setState] = useState({ loading: !c0, error: null });
  const [order, setOrder] = useColumnOrder();
  const [colW, setColW] = useState({});
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem('budj.colw') || 'null'); if (s && typeof s === 'object') setColW(s); } catch (e) { /* largeurs par défaut */ } }, []);
  const wide = useWide();
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const [dupFor, setDupFor] = useState(null);
  const [queue, setQueue] = useState(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('todo') === '1') setFlt({ ...EMPTY, cats: [TODO] });
    else if (/^\d{4}$/.test(sp.get('y') || '') && /^\d{2}$/.test(sp.get('m') || '')) setFlt({ ...EMPTY, years: [sp.get('y')], months: [sp.get('m')] });
  }, []);
  useEffect(() => onDataChange(() => setTick((n) => n + 1)), []);
  useEffect(() => { if (importing) setVeil(false); }, [importing]);

  // Glisser un fichier sur la page ouvre l'import.
  useEffect(() => {
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    let depth = 0;
    const enter = (e) => { if (hasFiles(e)) { depth += 1; setVeil(true); } };
    const leave = (e) => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) setVeil(false); } };
    const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const reset = () => { depth = 0; setVeil(false); };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); reset();
      // Dépôt dans la zone de la fenêtre d'import : elle charge déjà le fichier elle-même.
      if (e.target && e.target.closest && e.target.closest('.dropzone')) return;
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { setImportFile(f); setImporting(true); }
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over); window.addEventListener('dragend', reset);
    window.addEventListener('drop', drop, true); // capture : la zone d'import arrête la propagation de l'événement
    return () => {
      window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over); window.removeEventListener('dragend', reset);
      window.removeEventListener('drop', drop, true);
    };
  }, []);

  useEffect(() => {
    let off = false;
    const SEL = 'id,account_id,date,label,amount,category,cat_source,comment,hash';
    setState((s) => ({ loading: s.loading && !cacheGet('ops'), error: null }));
    Promise.all([
      loadAccounts(),
      // dup_ok (v10) : repli sans la colonne si la migration n'a pas encore été exécutée.
      loadTransactions({ select: `${SEL},dup_ok` }).catch(() => loadTransactions({ select: SEL })),
      Promise.all([loadPots(), loadEntries()]).catch(() => null),
    ])
      .then(([a, t, p]) => {
        if (off) return;
        const pd = p && p[0].length ? { pots: p[0], entries: p[1] } : null;
        cacheSet('ops', { accounts: a, txs: t, potData: pd });
        setAccounts(a); setTxs(t); setPotData(pd); setState({ loading: false, error: null });
      })
      .catch((e) => { if (!off) setState({ loading: false, error: friendly(e) }); });
    return () => { off = true; };
  }, [tick]);

  useEffect(() => setLimit(PAGE), [flt, q]);
  useEffect(() => { setSel((s0) => { const ids = new Set(txs.map((t) => t.id)); const n = new Set([...s0].filter((id) => ids.has(id))); return n.size === s0.size ? s0 : n; }); }, [txs]);

  const accById = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  const years = useMemo(() => {
    const ys = new Set(txs.map((t) => t.date.slice(0, 4)));
    ys.add(String(new Date().getFullYear()));
    return [...ys].sort().reverse();
  }, [txs]);

  const shown = useMemo(() => {
    const nq = norm(q.trim());
    return txs.filter((t) => {
      if (flt.years.length && !flt.years.includes(t.date.slice(0, 4))) return false;
      if (flt.months.length && !flt.months.includes(t.date.slice(5, 7))) return false;
      if (flt.accounts.length && !flt.accounts.includes(t.account_id)) return false;
      if (flt.cats.length && !flt.cats.includes(t.category || TODO)) return false;
      if (flt.sens === 'out' && t.amount >= 0) return false;
      if (flt.sens === 'in' && t.amount <= 0) return false;
      const abs = Math.abs(t.amount);
      if (flt.min !== '' && abs < num(flt.min)) return false;
      if (flt.max !== '' && abs > num(flt.max)) return false;
      return !nq || norm(t.label).includes(nq) || norm(t.comment || '').includes(nq);
    });
  }, [txs, flt, q]);
  const sum = shown.reduce((s, t) => s + t.amount, 0);

  const potTree = useMemo(() => (potData ? buildTree(potData.pots, ownBalances(potData.entries)) : []), [potData]);
  const potNodes = useMemo(() => flatNodes(potTree), [potTree]);
  const funded = useMemo(() => (potData ? fundedByTx(potData.entries) : {}), [potData]);
  const dups = useMemo(() => findDuplicates(txs), [txs]);
  const catOpts = useMemo(() => categoryOptions(), [txs, potData]); // eslint-disable-line react-hooks/exhaustive-deps
  const potInfo = useMemo(() => {
    const m = {};
    for (const p of potTree) { m[p.id] = p; for (const k of p.kids) m[k.id] = k; }
    return m;
  }, [potTree]);
  // Petite tirelire à côté de la catégorie quand l'opération est payée par un pot (lien catégorie → pot ou imputation manuelle).
  const potIcon = (t) => {
    if (!potData || funded[t.id] == null) return null;
    const ids = potData.entries.filter((e) => e.kind === 'spend' && e.transaction_id === t.id).map((e) => e.pot_id);
    const first = potInfo[ids[0]];
    const names = ids.map((id) => (potInfo[id] ? potInfo[id].name : '')).filter(Boolean).join(', ');
    return <span className="potico" title={`${t.amount < 0 ? 'Payé' : 'Remboursé'} par le pot ${names}`}><PigBank fill={1} color={first ? first.color : '#F4A0C4'} size={20} label={`Pot ${names}`} /></span>;
  };
  const spendLines = (id) => {
    const m = {};
    for (const e of potData.entries) if (e.kind === 'spend' && e.transaction_id === id) m[e.pot_id] = (m[e.pot_id] || 0) - Number(e.amount);
    return Object.entries(m).map(([pot_id, amount]) => ({ pot_id, amount: Math.round(amount * 100) / 100 }));
  };

  async function patchTx(t, patch, label = 'Modification d’opération') {
    const before = snapshotOf(t, patch);
    setTxs((xs) => xs.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    const { error } = await getSupabase().from('transactions').update(patch).eq('id', t.id);
    if (error) { setMsg(friendly(error)); setTick((n) => n + 1); return; }
    pushUndo(label, () => updateRow('transactions', t.id, before));
  }
  const setCategory = async (t, category) => {
    await patchTx(t, category ? { category, cat_source: 'manual' } : { category: null, cat_source: null }, 'Changement de catégorie');
    // Le lien catégorie → pot (déclencheur SQL) a pu créer ou retirer une imputation : on relit les imputations.
    if (potData) loadEntries().then((e) => setPotData((pd) => (pd ? { ...pd, entries: e } : pd))).catch(() => {});
  };
  async function pickCat(t, category, pattern) {
    await setCategory(t, category);
    if (pattern && pattern.trim()) {
      const sb = getSupabase();
      const r = await sb.from('rules').insert({ pattern: pattern.trim().toLowerCase(), category }).select('id').single();
      if (r.error) { setMsg(friendly(r.error)); return; }
      await reapplyRules(await loadRules());
      setTick((n) => n + 1);
      pushUndo('Ajout de règle', async () => {
        const d = await getSupabase().from('rules').delete().eq('id', r.data.id);
        if (d.error) throw d.error;
        await reapplyRules(await loadRules());
      });
    }
  }
  const todoCount = txs.filter((x) => !x.category).length;

  // Confirme que l'opération et ses jumelles sont légitimes (plus de signalement).
  async function confirmNotDup(t) {
    const ids = [t.id, ...(dups.get(t.id) || []).map((x) => x.id)];
    const { error } = await getSupabase().from('transactions').update({ dup_ok: true }).in('id', ids);
    if (error) { setMsg(friendly(error)); return; }
    setTxs((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, dup_ok: true } : x)));
    pushUndo('Doublon confirmé légitime', async () => { const r = await getSupabase().from('transactions').update({ dup_ok: false }).in('id', ids); if (r.error) throw r.error; });
    setDupFor(null);
  }

  async function removeTx(t) {
    if (!(await confirmAsk({ title: 'Supprimer l’opération', message: `Supprimer « ${stripCard(t.label)} » ? Tu pourras annuler (Ctrl+Z).` }))) return;
    const entries = potData ? potData.entries.filter((e) => e.transaction_id === t.id) : [];
    const { error } = await getSupabase().from('transactions').delete().eq('id', t.id);
    if (error) return setMsg(friendly(error));
    setTxs((xs) => xs.filter((x) => x.id !== t.id));
    pushUndo('Suppression d’opération', async () => {
      const sb = getSupabase();
      const r = await sb.from('transactions').insert(t);
      if (r.error) throw r.error;
      await sb.from('pot_entries').delete().eq('transaction_id', t.id).eq('kind', 'spend'); // imputation recréée par le déclencheur
      if (entries.length) {
        const r2 = await sb.from('pot_entries').insert(entries);
        if (r2.error) throw r2.error;
      }
    });
  }

  const selRows = txs.filter((t) => sel.has(t.id));
  const allChecked = shown.length > 0 && shown.every((t) => sel.has(t.id));
  const toggleOne = (id) => setSel((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSel(allChecked ? new Set() : new Set(shown.map((t) => t.id)));
  const chunks = (arr) => Array.from({ length: Math.ceil(arr.length / 100) }, (_, i) => arr.slice(i * 100, i * 100 + 100));

  async function applyBatch() {
    const rows = selRows;
    if (!rows.length) return;
    let patch;
    if (batch.prop === 'category') patch = batch.value ? { category: batch.value, cat_source: 'manual' } : { category: null, cat_source: null };
    else if (batch.prop === 'account') { if (!batch.value) return; patch = { account_id: batch.value }; }
    else if (batch.prop === 'date') { if (!batch.value) return; patch = { date: batch.value }; }
    else patch = { comment: batch.value.trim() || null };
    const groups = new Map();
    for (const t of rows) {
      const before = snapshotOf(t, patch), k = JSON.stringify(before);
      if (!groups.has(k)) groups.set(k, { before, ids: [] });
      groups.get(k).ids.push(t.id);
    }
    setBusyBatch(true); setMsg('');
    try {
      const sb = getSupabase();
      for (const c of chunks(rows.map((t) => t.id))) {
        const { error } = await sb.from('transactions').update(patch).in('id', c);
        if (error) throw error;
      }
      const ids = new Set(rows.map((t) => t.id));
      setTxs((xs) => xs.map((x) => (ids.has(x.id) ? { ...x, ...patch } : x)));
      pushUndo(`Modification de ${rows.length} opération(s)`, async () => {
        for (const g of groups.values()) {
          for (const c of chunks(g.ids)) {
            const { error } = await getSupabase().from('transactions').update(g.before).in('id', c);
            if (error) throw error;
          }
        }
      });
      setMsg(`${rows.length} opération(s) modifiée(s).`); setSel(new Set()); setBatch({ ...batch, value: '' });
    } catch (e) { setMsg(friendly(e)); setTick((n) => n + 1); }
    setBusyBatch(false);
  }

  async function deleteBatch() {
    const rows = selRows;
    if (!rows.length || !(await confirmAsk({ title: 'Supprimer la sélection', message: `Supprimer ${rows.length} opération(s) ? Tu pourras annuler (Ctrl+Z).` }))) return;
    const entries = potData ? potData.entries.filter((e) => sel.has(e.transaction_id)) : [];
    setBusyBatch(true); setMsg('');
    try {
      const sb = getSupabase();
      for (const c of chunks(rows.map((t) => t.id))) {
        const { error } = await sb.from('transactions').delete().in('id', c);
        if (error) throw error;
      }
      const ids = new Set(rows.map((t) => t.id));
      setTxs((xs) => xs.filter((x) => !ids.has(x.id)));
      pushUndo(`Suppression de ${rows.length} opération(s)`, async () => {
        for (const c of chunks(rows)) { const r = await getSupabase().from('transactions').insert(c); if (r.error) throw r.error; }
        for (const c of chunks(rows.map((x) => x.id))) await getSupabase().from('pot_entries').delete().in('transaction_id', c).eq('kind', 'spend');
        for (const c of chunks(entries)) { const r = await getSupabase().from('pot_entries').insert(c); if (r.error) throw r.error; }
      });
      setMsg(`${rows.length} opération(s) supprimée(s).`); setSel(new Set());
    } catch (e) { setMsg(friendly(e)); setTick((n) => n + 1); }
    setBusyBatch(false);
  }

  const set = (p) => setFlt((f) => ({ ...f, ...p }));
  const colSize = (k) => (k !== 'label' && colW[k] ? `${colW[k]}px` : COLS[k][1]);
  const gridStyle = wide ? { gridTemplateColumns: ['28px', ...order.map(colSize), '210px'].join(' '), gridTemplateAreas: 'none' } : undefined;
  const resizing = useRef(false);
  const startResize = (k) => (e) => {
    e.preventDefault(); e.stopPropagation();
    resizing.current = true;
    const x0 = e.clientX, w0 = e.currentTarget.parentElement.getBoundingClientRect().width;
    const move = (ev) => setColW((c) => ({ ...c, [k]: Math.round(Math.max(36, Math.min(360, w0 + ev.clientX - x0))) }));
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      resizing.current = false;
      setColW((c) => { try { localStorage.setItem('budj.colw', JSON.stringify(c)); } catch (err) { /* stockage indisponible */ } return c; });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const cell = (k) => (wide ? { order: order.indexOf(k), gridArea: 'auto' } : undefined);
  const selStyle = wide ? { order: -1, gridArea: 'auto' } : undefined;
  const actStyle = wide ? { order: 9, gridArea: 'auto' } : undefined;
  const panelStyle = { order: 20 };
  const dropOn = (k) => {
    if (dragKey && dragKey !== k) {
      const from = order.indexOf(dragKey), to = order.indexOf(k);
      const o = order.filter((x) => x !== dragKey);
      o.splice(from < to ? o.indexOf(k) + 1 : o.indexOf(k), 0, dragKey);
      setOrder(o);
    }
    setDragKey(null); setOverKey(null);
  };
  const active = JSON.stringify(flt) !== JSON.stringify(EMPTY);
  const sumOf = (list, label) => (list.length === 0 ? '' : list.length === 1 ? label(list[0]) : `${list.length}`);

  // Filtre de compte : seulement les comptes courants (les autres n'ont pas d'opérations à filtrer).
  const accOptions = accounts.filter((a) => !a.account_kind || a.account_kind === 'Courant').map((a) => ({ value: a.id, label: `${a.name}${a.shared ? ' (commun)' : ''}`, node: <><span className={'scopepill ' + (a.shared ? 'commun' : 'perso')}>{a.shared ? 'Commun' : 'Perso'}</span>{a.name}</> }));
  const sc = sortedCategories();
  const asOpt = (c) => ({ value: c.name, label: c.name, node: <Tag name={c.name} color={c.color} /> });
  const catOptions = [{ value: TODO, label: 'À catégoriser' }, ...sc.normal.map(asOpt), ...(sc.normal.length && sc.pots.length ? [{ separator: true }] : []), ...sc.pots.map(asOpt)];
  const accountEdit = accounts.map((a) => ({ value: a.id, label: a.name }));

  const onModalSaved = (what) => {
    const t = modal;
    setModal(null);
    if (what === 'delete' && t && t !== 'new') removeTx(t);
    else setTick((n) => n + 1);
  };

  return (
    <>
      <h1><Picto name="ops" />Opérations</h1>
      <div className="actionbar">
        {accounts.length > 0 && <button className="btn cta" onClick={() => setModal('new')}><PlusIcon />Ajouter une opération</button>}
        {accounts.length > 0 && <button className="btn ghost" onClick={() => setImporting(true)}><UploadIcon />Importer</button>}
      </div>
      <div className="quickm" role="group" aria-label="Période">
        {quickMonths().map((qm) => (
          <button key={qm.label} className={'chip' + (flt.years.length === 1 && flt.months.length === 1 && flt.years[0] === qm.y && flt.months[0] === qm.m ? ' on' : '')}
            style={{ '--c': '#7FCBA5' }} title={qm.title} onClick={() => set({ years: [qm.y], months: [qm.m] })}>{qm.label}</button>
        ))}
        {todoCount > 0 && <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setQueue(txs.filter((x) => !x.category).sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.id))}>Catégoriser un par un ({todoCount})</button>}
      </div>
      <div className="fbar">
        <input type="search" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
        <FilterMenu label="Année" summary={sumOf(flt.years, (y) => y)} active={flt.years.length > 0}>
          <Checklist options={years.map((y) => ({ value: y, label: y }))} value={flt.years} onChange={(v) => set({ years: v })} />
        </FilterMenu>
        <FilterMenu label="Mois" summary={sumOf(flt.months, (m) => MONTHS[+m - 1])} active={flt.months.length > 0}>
          <Checklist options={MONTHS.map((m, i) => ({ value: pad(i + 1), label: m }))} value={flt.months} onChange={(v) => set({ months: v })} />
        </FilterMenu>
        <FilterMenu label="Compte" summary={sumOf(flt.accounts, (id) => (accById[id] ? accById[id].name : ''))} active={flt.accounts.length > 0}>
          <Checklist options={accOptions} value={flt.accounts} onChange={(v) => set({ accounts: v })} />
        </FilterMenu>
        <FilterMenu label="Catégorie" summary={sumOf(flt.cats, (c) => (c === TODO ? 'À catégoriser' : c))} active={flt.cats.length > 0}>
          <Checklist options={catOptions} value={flt.cats} onChange={(v) => set({ cats: v })} />
        </FilterMenu>
        <FilterMenu label="Montant" summary={flt.sens === 'out' ? 'dépenses' : flt.sens === 'in' ? 'revenus' : ''} active={!!(flt.sens || flt.min || flt.max)}>
          <select value={flt.sens} onChange={(e) => set({ sens: e.target.value })} aria-label="Sens">
            <option value="">Dépenses et revenus</option>
            <option value="out">Dépenses</option>
            <option value="in">Revenus</option>
          </select>
          <input type="text" inputMode="decimal" placeholder="Min €" value={flt.min} onChange={(e) => set({ min: e.target.value })} />
          <input type="text" inputMode="decimal" placeholder="Max €" value={flt.max} onChange={(e) => set({ max: e.target.value })} />
        </FilterMenu>
        {active && <button className="btn ghost sm" onClick={() => setFlt(EMPTY)}>Tout effacer</button>}
      </div>

      {sel.size > 0 && (
        <div className="batchbar">
          <b>{sel.size} sélectionnée{sel.size > 1 ? 's' : ''}</b>
          <select value={batch.prop} onChange={(e) => setBatch({ prop: e.target.value, value: '' })} aria-label="Propriété à modifier">
            <option value="category">Catégorie</option>
            <option value="account">Compte</option>
            <option value="date">Date</option>
            <option value="comment">Commentaire</option>
          </select>
          {batch.prop === 'category' && (
            <select value={batch.value} onChange={(e) => setBatch({ ...batch, value: e.target.value })} aria-label="Catégorie">
              <option value="">À catégoriser</option>
              {catOpts.map((c, i) => (c === CATEGORY_SEP ? <option key={`s${i}`} disabled>──────────</option> : <option key={c} value={c}>{c}</option>))}
            </select>
          )}
          {batch.prop === 'account' && (
            <select value={batch.value} onChange={(e) => setBatch({ ...batch, value: e.target.value })} aria-label="Compte">
              <option value="">Choisir…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          {batch.prop === 'date' && <input type="date" value={batch.value} onChange={(e) => setBatch({ ...batch, value: e.target.value })} aria-label="Date" />}
          {batch.prop === 'comment' && <input type="text" placeholder="Commentaire (vide = effacer)" value={batch.value} onChange={(e) => setBatch({ ...batch, value: e.target.value })} />}
          <button className="btn sm" disabled={busyBatch} onClick={applyBatch}>Appliquer</button>
          <button className="btn danger sm" disabled={busyBatch} onClick={deleteBatch}>Suppr.</button>
          <button className="btn ghost sm" onClick={() => setSel(new Set())}>Désélectionner</button>
        </div>
      )}
      {msg && <div className="warn">{msg}</div>}
      {(order.join() !== DEFAULT_ORDER.join() || Object.keys(colW).length > 0) && <button className="btn ghost sm" style={{ marginBottom: 8 }} onClick={() => { setOrder(DEFAULT_ORDER); setColW({}); try { localStorage.removeItem('budj.colw'); } catch (e) { /* stockage indisponible */ } }}>Colonnes par défaut</button>}
      {state.error && <p className="err">{state.error}</p>}
      {!state.loading && !state.error && accounts.length === 0 && <div className="warn">Aucun compte : crée-en un dans Réglages pour ajouter ou importer des opérations.</div>}
      {state.loading ? <p className="muted">Chargement…</p> : (
        <>
          <p className="hint">
            {shown.length} opération{shown.length > 1 ? 's' : ''} · total {eur(sum, 2)}. Double-clic sur une cellule pour la modifier, glisse les en-têtes pour réordonner les colonnes, tire leur bord droit pour les élargir ; un nouvel ajout reprend les filtres actifs.
          </p>
          {shown.length === 0 ? <p className="muted">Aucune opération avec ces filtres.</p> : (
            <>
              <div className="txhead" style={gridStyle}>
                <span><input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Tout sélectionner" /></span>
                {order.map((k) => (
                  <span key={k} draggable className={'draggable' + (overKey === k ? ' over' : '') + (k === 'amount' ? ' ra' : '')} title="Glisse pour déplacer la colonne"
                    onDragStart={(e) => { if (resizing.current) { e.preventDefault(); return; } setDragKey(k); }} onDragOver={(e) => { e.preventDefault(); setOverKey(k); }}
                    onDragLeave={() => setOverKey(null)} onDrop={() => dropOn(k)} onDragEnd={() => { setDragKey(null); setOverKey(null); }}>
                    {COLS[k][0]}
                    {k !== 'label' && <i className="colgrip" draggable={false} onPointerDown={startResize(k)} title="Glisse pour ajuster la largeur" />}
                  </span>
                ))}
                <span />
              </div>
              <ul className="list" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                {shown.slice(0, limit).map((t) => {
                  const dm = `${t.date.slice(8, 10)}/${t.date.slice(5, 7)}`;
                  const saveDate = (nv) => { if (/^\d{4}-\d{2}-\d{2}$/.test(nv)) patchTx(t, { date: nv }); };
                  return (
                    <li key={t.id} className={'txrow scope-' + (accById[t.account_id] && accById[t.account_id].shared ? 'commun' : 'perso')} style={gridStyle}>
                      <span className="c-sel" style={selStyle}><input type="checkbox" checked={sel.has(t.id)} onChange={() => toggleOne(t.id)} aria-label="Sélectionner" /></span>
                      <Editable className="c-date muted" style={cell('date')} type="date" value={t.date} onSave={saveDate}
                        display={<>{dm}<span className="yr-inline">/{t.date.slice(0, 4)}</span></>} title="Double-clic pour modifier la date" />
                      <Editable className="c-year muted" style={cell('year')} type="date" value={t.date} onSave={saveDate} display={t.date.slice(0, 4)} title="Double-clic pour modifier la date" />
                      <span className="c-label" style={cell('label')}>
                        <Editable className="lbl" type="textarea" value={t.label} title={t.label}
                          onSave={(nv) => { if (nv.trim()) patchTx(t, { label: nv.trim() }); }} display={stripCard(t.label)} />
                        {dups.has(t.id) && <button className="dupbtn" onClick={() => setDupFor(t)} aria-label="Doublon potentiel : vérifier" title="Doublon potentiel : cliquer pour vérifier"><WarnIcon /></button>}
                        {t.comment && <button className="bubble" onClick={() => setNoteFor(noteFor === t.id ? null : t.id)} aria-label="Voir le commentaire" title="Commentaire"><BubbleIcon /></button>}
                      </span>
                      <Editable className="c-acct muted" style={cell('account')} type="select" options={accountEdit} value={t.account_id}
                        onSave={(nv) => patchTx(t, { account_id: nv })}
                        display={accById[t.account_id] ? <span className="c-acct" title={accById[t.account_id].name}><span className={'scopepill ' + (accById[t.account_id].shared ? 'commun' : 'perso')}>{accById[t.account_id].shared ? 'Commun' : 'Perso'}</span><BankIcon bank={accById[t.account_id].bank} size={20} /></span> : ''} />
                      <span className="c-cat" style={cell('category')}><TagSelect value={t.category || ''} onChange={(c) => setCategory(t, c)} options={catOpts} />{potIcon(t)}</span>
                      <Editable className={'c-amt amt' + (t.amount > 0 ? ' pos' : '')} style={cell('amount')} type="number" value={String(t.amount)}
                        title="Double-clic pour modifier (négatif = dépense)"
                        onSave={(nv) => { const n = Number(String(nv).replace(',', '.').replace(/\s/g, '')); if (Number.isFinite(n) && n !== 0) patchTx(t, { amount: Math.round(n * 100) / 100 }); }}
                        display={eur(t.amount, 2)} />
                      <span className="c-act" style={actStyle}>
                        {potData && t.amount < 0 && !(accById[t.account_id] && accById[t.account_id].shared) && (
                          <button className="btn ghost sm" onClick={() => setSplitFor(splitFor === t.id ? null : t.id)} title="Payer avec un ou plusieurs pots">
                            {funded[t.id] ? `Pot ${eur(funded[t.id])}` : 'Pot'}
                          </button>
                        )}
                        <button className="btn ghost sm" onClick={() => setModal(t)}>Modifier</button>
                        <button className="btn danger sm" onClick={() => removeTx(t)}>Suppr.</button>
                      </span>
                      {noteFor === t.id && t.comment && (
                        <div className="c-edit" style={panelStyle}><div className="note"><span>{t.comment}</span><button className="btn ghost sm" onClick={() => setModal(t)}>Modifier</button></div></div>
                      )}
                      {splitFor === t.id && (
                        <div className="c-edit" style={panelStyle}>
                          <PotSplit tx={t} nodes={potNodes} existing={spendLines(t.id)}
                            onDone={() => { setSplitFor(null); setTick((n) => n + 1); }} onCancel={() => setSplitFor(null)} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {shown.length > limit && <button className="btn ghost more" onClick={() => setLimit((l) => l + PAGE)}>Afficher plus</button>}
        </>
      )}

      {modal && (
        <TxModal tx={modal === 'new' ? null : modal} defaults={modal === 'new' ? defaultsFromFilters(flt) : null}
          accounts={accounts} onClose={() => setModal(null)} onSaved={onModalSaved} />
      )}
      {queue && <CatQueue ids={queue} txs={txs} accounts={accounts} onPick={pickCat} onClose={() => setQueue(null)} />}
      {dupFor && (
        <Modal title="Doublon potentiel" onClose={() => setDupFor(null)}>
          <div className="formgrid flat">
            <p className="hint" style={{ margin: 0 }}>Même compte, même montant, dates proches et libellés similaires.</p>
            {[dupFor, ...(dups.get(dupFor.id) || [])].map((x, i) => (
              <div className="item" key={x.id}>
                <span>{i === 0 ? <b>Celle-ci</b> : 'Jumelle'} · {dateFr(x.date)} · {stripCard(x.label)}{x.hash && x.hash.startsWith('manual:') ? ' (saisie manuelle)' : ''}</span>
                <span className="amt">{eur(x.amount, 2)}</span>
              </div>
            ))}
            <div className="form">
              <button className="btn" onClick={() => confirmNotDup(dupFor)}>Ce n’est pas un doublon</button>
              <button className="btn danger" onClick={() => { const t = dupFor; setDupFor(null); removeTx(t); }}>Supprimer celle-ci</button>
              <button className="btn ghost" onClick={() => setDupFor(null)}>Fermer</button>
            </div>
          </div>
        </Modal>
      )}
      {veil && !importing && <div className="dropveil"><div>Dépose le fichier CSV pour l’importer</div></div>}
      {importing && (
        <ImportPanel accounts={accounts} initialFile={importFile} onClose={() => { setImporting(false); setImportFile(null); }}
          onDone={(m) => { setImporting(false); setImportFile(null); setMsg(m); setFlt(EMPTY); setTick((n) => n + 1); }} />
      )}
    </>
  );
}
