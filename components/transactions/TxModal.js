'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { loadRules, reapplyRules, updateRow } from '../../lib/data.js';
import { categoryOptions } from '../../lib/categories.js';
import { suggestPattern } from '../../lib/rules.js';
import { pushUndo, snapshotOf } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { TagSelect } from '../Tag.js';
import Modal from '../Modal.js';
import { parseDecimal as num, isoToday as today } from '../../lib/utils.js';

export function TxModal({ tx, defaults, accounts, onClose, onSaved }) {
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
