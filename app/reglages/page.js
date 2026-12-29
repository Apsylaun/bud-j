'use client';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { loadAccounts, loadRules, loadBalances, reapplyRules, loadCategories } from '../../lib/data.js';
import { categoryOptions, groupList, SWATCHES, KIND_LABEL, PROTECTED_KINDS, CATEGORY_SEP } from '../../lib/categories.js';
import { BANKS } from '../../lib/accounts.js';
import { confirmAsk } from '../../lib/confirm.js';
import PigBank from '../../components/PigBank.js';
import { exportAllJson, exportTransactionsCsv } from '../../lib/export.js';
import { pushUndo, onDataChange } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { Tag } from '../../components/Tag.js';
import Term from '../../components/Term.js';
import Colors from '../../components/Colors.js';
import Picto from '../../components/Picto.js';
import PotModal from '../../components/PotModal.js';
import { loadPots, loadEntries, buildTree, ownBalances, flatNodes } from '../../lib/pots.js';
import { eur, dateFr, monthLabel } from '../../lib/format.js';
import { check } from '../../components/reglages/helpers.js';
import { AccountModal } from '../../components/reglages/AccountModal.js';
import { CategoryModal } from '../../components/reglages/CategoryModal.js';
import { GroupModal } from '../../components/reglages/GroupModal.js';

'use client';

export default function Reglages() {
  const [accounts, setAccounts] = useState([]);
  const [balances, setBalances] = useState({});
  const [rules, setRules] = useState([]);
  const [cats, setCats] = useState([]);
  const [groups, setGroups] = useState([]);
  const [catsOk, setCatsOk] = useState(true);
  const [potData, setPotData] = useState(null); // null = pots non installés
  const [modal, setModal] = useState(null); // { type, item }
  const [msg, setMsg] = useState('');
  const [cat, setCat] = useState({ name: '', kind: 'expense', color: SWATCHES[0] });
  const [rule, setRule] = useState({ pattern: '', category: 'Courses' });
  const sb = getSupabase();

  const refresh = useCallback(async () => {
    try {
      const [a, r, b, c, p] = await Promise.all([loadAccounts(), loadRules(), loadBalances(), loadCategories(), Promise.all([loadPots(), loadEntries()]).catch(() => null)]);
      setAccounts(a); setRules(r); setBalances(b); setCatsOk(c !== null); setPotData(p ? { pots: p[0], entries: p[1] } : null);
      setCats(c || []); setGroups(groupList());
    } catch (e) { setMsg(friendly(e)); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => onDataChange(refresh), [refresh]);

  const attempt = async (fn) => {
    setMsg('');
    try { await fn(); await refresh(); } catch (e) { setMsg(friendly(e)); }
  };
  const saved = () => { setModal(null); refresh(); };
  const banks = [...new Set([...accounts.map((a) => a.bank).filter((b) => b && b !== 'À préciser'), ...BANKS])];

  const delAccount = (a) => {
    const shared = !!a.shared;
    confirmAsk({
      title: shared ? 'Supprimer le compte commun' : 'Supprimer le compte',
      message: shared
        ? `« ${a.name} » est un compte commun : sa suppression efface ses opérations pour vous deux, sans retour possible. Une sauvegarde complète (JSON) sera téléchargée avant la suppression.`
        : `Supprimer « ${a.name} » et toutes ses opérations ? Cette action est définitive.`,
      requireText: a.name, confirmLabel: shared ? 'Sauvegarder puis supprimer' : 'Supprimer',
    }).then((ok) => ok && attempt(async () => {
      if (shared) await exportAllJson();
      check(await sb.from('accounts').delete().eq('id', a.id));
    }));
  };
  const addCat = (e) => {
    e.preventDefault();
    attempt(async () => {
      const sort = cats.reduce((m, c) => Math.max(m, c.sort || 0), 0) + 1;
      const name = cat.name.trim();
      check(await sb.from('categories').insert({ name, kind: cat.kind, color: cat.color, sort }));
      pushUndo(`Création de « ${name} »`, async () => check(await getSupabase().rpc('delete_category', { p_name: name })));
      setCat({ ...cat, name: '' });
    });
  };
  const delCat = (c) => {
    confirmAsk({ title: 'Supprimer la catégorie', message: `Supprimer « ${c.name} » ? Les opérations concernées repasseront en « à catégoriser ». Cette action est définitive.`, requireText: c.name })
      .then((ok) => ok && attempt(async () => check(await sb.rpc('delete_category', { p_name: c.name }))));
  };
  const delGroup = (g) => {
    confirmAsk({ title: 'Supprimer le groupe', message: `Supprimer le groupe « ${g.name} » ? Ses catégories ne sont pas supprimées.` })
      .then((ok) => ok && attempt(async () => check(await sb.from('category_groups').delete().eq('id', g.id))));
  };

  const potTree = potData ? buildTree(potData.pots, ownBalances(potData.entries)) : [];
  const byLabel = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  const sortedCats = { normal: cats.filter((c) => !c.pot_id).sort(byLabel), pots: cats.filter((c) => c.pot_id).sort(byLabel) };
  const delPot = (p) => {
    const warn = (potData && potData.entries.some((e) => e.pot_id === p.id)) || (p.kids && p.kids.length) ? ' Son historique (et celui de ses sous-objectifs) sera perdu.' : '';
    confirmAsk({ title: 'Supprimer le pot', message: `Supprimer « ${p.name} » ?${warn} Cette action est définitive.`, requireText: p.name })
      .then((ok) => ok && attempt(async () => check(await sb.from('pots').delete().eq('id', p.id))));
  };
  const potRow = (p, kid) => (
    <div className={'item' + (kid ? ' kid' : '')} key={p.id}>
      <span>
        {p.emoji ? `${p.emoji} ` : <i className="dot" style={{ background: p.color }} />} {p.name}
        {p.role === 'rest' && <span className="badge"><Term k="reste">absorbe l’écart</Term></span>}
        {p.role === 'deficit' && <span className="badge"><Term k="imprevu">absorbe les déficits</Term></span>}
        {p.target ? <span className="badge">objectif {eur(p.target)}{p.target_date ? ` · avant ${monthLabel(p.target_date.slice(0, 7))}` : ''}</span> : null}
      </span>
      <span className="form">
        <button className="btn ghost sm" onClick={() => setModal({ type: 'pot', item: p })}>Modifier</button>
        {!p.role && <button className="btn danger sm" onClick={() => delPot(p)}>Suppr.</button>}
      </span>
    </div>
  );

  const syncRules = async () => {
    const n = await reapplyRules(await loadRules());
    setMsg(`${n} opération(s) recatégorisée(s).`);
  };
  const addRule = (e) => {
    e.preventDefault();
    attempt(async () => {
      const row = { pattern: rule.pattern.trim().toLowerCase(), category: rule.category };
      const { data, error } = await sb.from('rules').insert(row).select('id').single();
      if (error) throw error;
      pushUndo('Ajout de règle', async () => {
        check(await getSupabase().from('rules').delete().eq('id', data.id));
        await reapplyRules(await loadRules());
      });
      setRule({ ...rule, pattern: '' });
      await syncRules();
    });
  };
  const delRule = (r) => attempt(async () => {
    check(await sb.from('rules').delete().eq('id', r.id));
    pushUndo('Suppression de règle', async () => {
      check(await getSupabase().from('rules').insert({ pattern: r.pattern, category: r.category }));
      await reapplyRules(await loadRules());
    });
    await syncRules();
  });

  return (
    <>
      <h1><Picto name="set" />Réglages</h1>
      {msg && <div className="warn">{msg}</div>}

      <details className="toggle sec-pat">
        <summary>Comptes</summary>
        <div className="body">
      {accounts.map((a) => (
        <div className="item" key={a.id}>
          <div>
            {a.name}
            <span className="badge">{a.bank}</span>
            {a.envelope && <span className="badge">{a.envelope}</span>}
            {a.account_kind && <span className="badge">{a.account_kind}</span>}
            {a.shared && <span className="badge">Commun</span>}
            {balances[a.id] && <div className="muted">Dernier solde connu : {eur(balances[a.id].balance, 2)} au {dateFr(balances[a.id].date)}</div>}
          </div>
          <span className="form">
            <button className="btn ghost sm" onClick={() => setModal({ type: 'account', item: a })}>Modifier</button>
            <button className="btn danger sm" onClick={() => delAccount(a)}>Suppr.</button>
          </span>
        </div>
      ))}
      <p style={{ marginTop: 12 }}><button className="btn" onClick={() => setModal({ type: 'account', item: null })}>+ Ajouter un compte</button></p>
      <p className="hint">Un compte commun est visible et modifiable par les deux utilisateurs. Les actifs du patrimoine se rattachent à un compte et héritent de sa banque, de son enveloppe et de son type.</p>
        </div>
      </details>

      <details className="toggle sec-ops">
        <summary>Catégories</summary>
        <div className="body">
          {!catsOk && <div className="warn">Catégories modifiables indisponibles : exécute <code>supabase/008_update.sql</code> dans Supabase.</div>}
          {catsOk && (
            <>
              <p className="hint">Les catégories sont communes aux deux utilisateurs. Renommer ou supprimer une catégorie met à jour toutes les opérations.</p>
              {[...sortedCats.normal, null, ...sortedCats.pots].map((c, i) => (c === null ? (sortedCats.normal.length && sortedCats.pots.length ? <hr key="sep" className="chksep" /> : null) : (
                <div className="item" key={c.id}>
                  <span><Tag name={c.name} color={c.color} /><span className="badge">{KIND_LABEL[c.kind]}</span>{c.pot_id ? <span className="badge"><PigBank fill={1} color="#F4A0C4" size={14} label="Pot" /> Pots</span> : c.group && <span className="badge">{c.group}</span>}</span>
                  <span className="form">
                    <button className="btn ghost sm" onClick={() => setModal({ type: 'cat', item: c })}>Modifier</button>
                    {!PROTECTED_KINDS.includes(c.kind) && <button className="btn danger sm" onClick={() => delCat(c)}>Suppr.</button>}
                  </span>
                </div>
              )))}
              <form onSubmit={addCat} style={{ marginTop: 14 }}>
                <div className="form">
                  <input type="text" placeholder="Nouveau tag (ex : Cadeaux)" value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} required />
                  <select value={cat.kind} onChange={(e) => setCat({ ...cat, kind: e.target.value })} aria-label="Nature">
                    <option value="expense">Dépense</option>
                    <option value="income">Revenu</option>
                  </select>
                  <Tag name={cat.name || 'Aperçu'} color={cat.color} />
                  <button className="btn">Créer</button>
                </div>
                <Colors value={cat.color} onPick={(color) => setCat({ ...cat, color })} />
              </form>
            </>
          )}
        </div>
      </details>

      <details className="toggle sec-ops">
        <summary><Term k="groupe">Groupes de catégories</Term></summary>
        <div className="body">
          {!catsOk && <div className="warn">Groupes indisponibles : exécute <code>supabase/008_update.sql</code> dans Supabase.</div>}
          {catsOk && (
            <>
              <p className="hint">Les groupes regroupent des catégories dans le schéma de flux du tableau de bord (revenus → groupes → catégories).</p>
              {groups.map((g) => (
                <div className="item" key={g.id}>
                  <span>
                    <span className="tag" style={{ '--c': g.color }}>{g.name}</span>{' '}
                    <span className="muted">{cats.filter((c) => c.group_id === g.id).map((c) => c.name).join(', ') || 'aucune catégorie'}</span>
                  </span>
                  <span className="form">
                    <button className="btn ghost sm" onClick={() => setModal({ type: 'group', item: g })}>Modifier</button>
                    <button className="btn danger sm" onClick={() => delGroup(g)}>Suppr.</button>
                  </span>
                </div>
              ))}
              <p style={{ marginTop: 12 }}><button className="btn" onClick={() => setModal({ type: 'group', item: null })}>+ Ajouter un groupe</button></p>
            </>
          )}
        </div>
      </details>

      <details className="toggle sec-ops">
        <summary>Règles de catégorisation</summary>
        <div className="body">
      <p className="hint">Si le libellé contient le mot-clé, la catégorie est appliquée à l’import. Tes choix manuels ne sont jamais écrasés. Des règles par défaut existent (courses, transport, <Term k="placement">placement</Term>, retraits…). On peut aussi créer une règle depuis la fenêtre « Modifier » d’une opération.</p>
      {rules.map((r) => (
        <div className="item" key={r.id}>
          <span>« {r.pattern} » <Tag name={r.category} /></span>
          <button className="btn danger sm" onClick={() => delRule(r)}>Suppr.</button>
        </div>
      ))}
      <form className="form" onSubmit={addRule} style={{ marginTop: 12 }}>
        <input type="text" placeholder="Mot-clé (ex : martin yann)" value={rule.pattern} onChange={(e) => setRule({ ...rule, pattern: e.target.value })} required />
        <select value={rule.category} onChange={(e) => setRule({ ...rule, category: e.target.value })}>
          {categoryOptions().map((c, i) => (c === CATEGORY_SEP ? <option key={`s${i}`} disabled>──────────</option> : <option key={c}>{c}</option>))}
        </select>
        <button className="btn">Ajouter</button>
      </form>
        </div>
      </details>

      <details className="toggle sec-pots">
        <summary>Pots</summary>
        <div className="body">
          {potData === null ? <div className="warn">Pots indisponibles : exécute <code>supabase/002_pots.sql</code> dans Supabase.</div> : (
            <>
              <p className="hint">Un pot reçoit une part de l’excédent mensuel ; un <Term k="sousobjectif">sous-objectif</Term> est un projet daté rattaché à un pot. « Reste » et « Imprévu » sont obligatoires.</p>
              {potTree.map((m) => (
                <div key={m.id}>
                  {potRow(m, false)}
                  {m.kids.map((k) => potRow(k, true))}
                </div>
              ))}
              <div className="form" style={{ marginTop: 12 }}>
                <button className="btn" onClick={() => setModal({ type: 'pot', item: null, parent: '' })}>+ Ajouter un pot</button>
                <button className="btn ghost" disabled={!potTree.length} onClick={() => setModal({ type: 'pot', item: null, parent: potTree[0] ? potTree[0].id : '' })}>+ Sous-objectif</button>
              </div>
            </>
          )}
        </div>
      </details>

      <details className="toggle sec-save">
        <summary>Sauvegarde et sécurité</summary>
        <div className="body">
          <p className="hint">Télécharge une copie de tes données (comptes, opérations, catégories, pots, patrimoine). Le fichier contient des informations financières : range-le dans un endroit sûr. Fais-le régulièrement, avant tout gros ménage.</p>
          <div className="form">
            <button className="btn" onClick={() => attempt(async () => { const n = await exportAllJson(); setMsg(`Sauvegarde téléchargée (${n} lignes).`); })}>Tout exporter (JSON)</button>
            <button className="btn ghost" onClick={() => attempt(async () => { const n = await exportTransactionsCsv(); setMsg(`${n} opérations exportées.`); })}>Opérations (CSV)</button>
          </div>
          <p className="hint" style={{ marginTop: 14 }}>Téléphone perdu ou ordinateur partagé : déconnecte cet appareil et tous les autres. Il faudra te reconnecter partout.</p>
          <div className="form">
            <button className="btn danger" onClick={() => confirmAsk({ title: 'Déconnecter tous les appareils', message: 'Toutes tes sessions seront fermées, y compris celle-ci.', confirmLabel: 'Déconnecter partout' }).then((ok) => ok && getSupabase().auth.signOut({ scope: 'global' }))}>Déconnecter tous mes appareils</button>
          </div>
        </div>
      </details>

      {modal && modal.type === 'account' && <AccountModal account={modal.item} banks={banks} onClose={() => setModal(null)} onSaved={saved} />}
      {modal && modal.type === 'cat' && <CategoryModal cat={modal.item} potOptions={potData ? flatNodes(potTree) : []} onClose={() => setModal(null)} onSaved={saved} />}
      {modal && modal.type === 'group' && <GroupModal group={modal.item} onClose={() => setModal(null)} onSaved={saved} />}
      {modal && modal.type === 'pot' && potData && (
        <PotModal pot={modal.item} orig={modal.item ? potData.pots.find((x) => x.id === modal.item.id) : null} parent={modal.parent}
          mains={potTree} sortBase={potData.pots.length} hasEntries={!!modal.item && potData.entries.some((e) => e.pot_id === modal.item.id)}
          onClose={() => setModal(null)} onSaved={saved} />
      )}
    </>
  );
}
