'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { updateRow } from '../../lib/data.js';
import { ENVELOPES, kindForEnvelope } from '../../lib/accounts.js';
import { KINDS } from '../../lib/wealth.js';
import { pushUndo, snapshotOf } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import Term from '../Term.js';
import Modal from '../Modal.js';
import { check } from './helpers.js';

// Compte : nom, banque, type d'enveloppe (qui détermine le type de compte), compte commun.
export function AccountModal({ account, banks, onClose, onSaved }) {
  const isNew = !account;
  const [f, setF] = useState({
    name: account ? account.name : '', bank: account ? account.bank : '',
    envelope: account ? account.envelope || 'Compte courant' : 'Compte courant',
    kind: account ? account.account_kind || 'Courant' : 'Courant', shared: account ? account.shared : false,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const sb = getSupabase();
      const row = { name: f.name.trim(), bank: f.bank.trim() || 'À préciser', envelope: f.envelope, account_kind: f.kind };
      if (isNew) {
        const { data, error } = await sb.from('accounts').insert({ ...row, shared: f.shared }).select('id').single();
        if (error) throw error;
        pushUndo('Ajout de compte', async () => check(await getSupabase().from('accounts').delete().eq('id', data.id)));
      } else {
        const before = snapshotOf(account, row);
        check(await sb.from('accounts').update(row).eq('id', account.id));
        pushUndo(`Modification de « ${account.name} »`, () => updateRow('accounts', account.id, before));
      }
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  return (
    <Modal title={isNew ? 'Nouveau compte' : 'Modifier le compte'} onClose={onClose}>
      <form className="formgrid flat" onSubmit={save}>
        <label className="fld"><span>Nom du compte</span><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="ex : PEA Bourse Direct" required /></label>
        <label className="fld"><span><Term k="banque">Banque</Term></span>
          <input type="text" list="banks" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} placeholder="ex : Crédit Agricole" />
          <datalist id="banks">{banks.map((b) => <option key={b} value={b} />)}</datalist>
        </label>
        <label className="fld"><span>Type d’<Term k="enveloppe">enveloppe</Term></span>
          <select value={f.envelope} onChange={(e) => setF({ ...f, envelope: e.target.value, kind: kindForEnvelope(e.target.value) })}>
            {(ENVELOPES.includes(f.envelope) ? ENVELOPES : [f.envelope, ...ENVELOPES]).map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label className="fld"><span><Term k="typecompte">Type de compte</Term></span>
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            {KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        {isNew && <label className="check"><input type="checkbox" checked={f.shared} onChange={(e) => setF({ ...f, shared: e.target.checked })} /> Compte commun (visible par les deux utilisateurs)</label>}
        <p className="hint" style={{ margin: 0 }}>Les actifs liés à ce compte héritent automatiquement de sa banque, de son enveloppe et de son type.</p>
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>{isNew ? 'Créer' : 'Enregistrer'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Modal>
  );
}
