'use client';
import { useState } from 'react';
import { getSupabase } from '../lib/supabase.js';
import { updateRow } from '../lib/data.js';
import { pushUndo, snapshotOf } from '../lib/undo.js';
import { friendly } from '../lib/errors.js';
import { paletteColor } from '../lib/categories.js';
import Modal from './Modal.js';
import Colors from './Colors.js';
import Term from './Term.js';
import EmojiPicker from './EmojiPicker.js';
import { confirmAsk } from '../lib/confirm.js';

const FaceIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="9" cy="10" r="1.2" fill="currentColor" /><circle cx="15" cy="10" r="1.2" fill="currentColor" /><path d="M8 14.5c1 1.6 2.4 2.3 4 2.3s3-.7 4-2.3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
);

const num = (s) => Number(String(s).replace(',', '.')) || 0;

// Ajout / modification d'un pot ou d'un sous-objectif (nom, emoji, couleur, objectif et échéance).
// pot = nœud existant (modification) ou null ; orig = ligne brute en base ; parent = pot parent présélectionné ; mains = pots principaux.
export default function PotModal({ pot, orig, parent, mains = [], sortBase = 0, hasEntries = false, onClose, onSaved }) {
  const isNew = !pot;
  const [f, setF] = useState({
    name: pot ? pot.name : '', emoji: pot && pot.emoji ? pot.emoji : '',
    parent: pot ? (pot.parent_id || '') : (parent || ''),
    target: pot && pot.target != null ? String(pot.target) : '', date: pot && pot.target_date ? pot.target_date : '',
    color: pot && pot.color ? pot.color : paletteColor(sortBase),
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(false);
  const isKid = isNew ? !!f.parent : !!pot.parent_id;

  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const sb = getSupabase();
      const row = { name: f.name.trim(), emoji: f.emoji.trim() || null, target: f.target ? num(f.target) : null, target_date: f.date || null };
      if (isNew) {
        const { data, error } = await sb.from('pots').insert({ ...row, parent_id: f.parent || null, color: f.color, sort: sortBase }).select('id').single();
        if (error) throw error;
        pushUndo(isKid ? 'Ajout de sous-objectif' : 'Ajout de pot', async () => { const r = await getSupabase().from('pots').delete().eq('id', data.id); if (r.error) throw r.error; });
      } else {
        if (f.color !== pot.color) row.color = f.color;
        const before = snapshotOf(orig || pot, row);
        const { error } = await sb.from('pots').update(row).eq('id', pot.id);
        if (error) throw error;
        pushUndo(`Modification de « ${pot.name} »`, () => updateRow('pots', pot.id, before));
      }
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  async function remove() {
    const warn = hasEntries || (pot.kids && pot.kids.length) ? ' Son historique (et celui de ses sous-objectifs) sera perdu.' : '';
    if (!(await confirmAsk({ title: 'Supprimer le pot', message: `Supprimer « ${pot.name} » ?${warn} Cette action est définitive.`, requireText: pot.name }))) return;
    const { error } = await getSupabase().from('pots').delete().eq('id', pot.id);
    if (error) return setErr(friendly(error));
    onSaved();
  }

  return (
    <Modal title={isNew ? (isKid ? 'Nouveau sous-objectif' : 'Nouveau pot') : (isKid ? 'Modifier le sous-objectif' : 'Modifier le pot')} onClose={onClose}>
      <form className="formgrid flat" onSubmit={save}>
        <div className="form" style={{ flexWrap: 'nowrap' }}>
          <button type="button" className="emojibtn" onClick={() => setPick((p) => !p)} aria-label="Choisir un emoji" title="Choisir un emoji">
            {f.emoji ? <span>{f.emoji}</span> : <FaceIcon />}
          </button>
          <input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nom" required aria-label="Nom" style={{ flex: 1 }} />
        </div>
        {pick && (
          <div className="emojipanel">
            <EmojiPicker onPick={(u) => { setF((x) => ({ ...x, emoji: u })); setPick(false); }} />
            {f.emoji && <button type="button" className="btn ghost sm" onClick={() => { setF({ ...f, emoji: '' }); setPick(false); }}>Retirer l’emoji</button>}
          </div>
        )}
        {isNew && (
          <label className="fld"><span>Rattaché à</span>
            <select value={f.parent} onChange={(e) => setF({ ...f, parent: e.target.value })}>
              <option value="">Aucun : pot principal</option>
              {mains.map((m) => <option key={m.id} value={m.id}>Sous-objectif de « {m.name} »</option>)}
            </select>
          </label>
        )}
        <div className="form">
          <label className="fld"><span>Objectif (€)</span><input type="text" inputMode="decimal" className="num" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></label>
          <label className="fld"><span><Term k="horizon">Horizon</Term></span><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        </div>
        <Colors value={f.color} onPick={(color) => setF({ ...f, color })} />
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>{isNew ? 'Créer' : 'Enregistrer'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          {!isNew && !pot.role && <button type="button" className="btn danger" onClick={remove}>Suppr.</button>}
        </div>
      </form>
    </Modal>
  );
}
