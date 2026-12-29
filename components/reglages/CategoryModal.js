'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { groupList, KIND_LABEL, PROTECTED_KINDS } from '../../lib/categories.js';
import { pushUndo } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { Tag } from '../Tag.js';
import Term from '../Term.js';
import Colors from '../Colors.js';
import Modal from '../Modal.js';
import { check } from './helpers.js';

// Catégorie : nom, couleur, nature, groupe.
export function CategoryModal({ cat, potOptions, onClose, onSaved }) {
  const locked = PROTECTED_KINDS.includes(cat.kind);
  const groups = groupList();
  const [f, setF] = useState({ name: cat.name, color: cat.color, kind: cat.kind, group: cat.group_id || '', pot: cat.pot_id || '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const sb = getSupabase();
      const name = f.name.trim();
      if (!name) throw new Error('Le nom ne peut pas être vide.');
      const renamed = !locked && name !== cat.name;
      if (renamed) check(await sb.rpc('rename_category', { p_old: cat.name, p_new: name }));
      const patch = {};
      const potChanged = (f.pot || '') !== (cat.pot_id || '');
      // Lier à un pot place la catégorie dans le groupe « Pots » (créé au besoin).
      if (potChanged && f.pot && !locked) {
        const g = groups.find((x) => x.name === 'Pots');
        let gid = g && g.id;
        if (!gid) {
          const r = await sb.from('category_groups').insert({ name: 'Pots', color: '#EDA3C8', sort: groups.length }).select('id').single();
          check(r); gid = r.data.id;
        }
        f.group = gid;
      }
      if (f.color !== cat.color) patch.color = f.color;
      if (!locked && f.kind !== cat.kind) patch.kind = f.kind;
      if ((f.group || null) !== (cat.group_id || null)) patch.group_id = f.group || null;
      if (Object.keys(patch).length) check(await sb.from('categories').update(patch).eq('id', cat.id));
      if (potChanged) {
        if (f.pot) check(await sb.from('category_pots').upsert({ category_id: cat.id, pot_id: f.pot }, { onConflict: 'owner_id,category_id' }));
        else check(await sb.from('category_pots').delete().eq('category_id', cat.id));
      }
      pushUndo(`Modification de « ${cat.name} »`, async () => {
        const c = getSupabase();
        if (potChanged) {
          if (cat.pot_id) check(await c.from('category_pots').upsert({ category_id: cat.id, pot_id: cat.pot_id }, { onConflict: 'owner_id,category_id' }));
          else check(await c.from('category_pots').delete().eq('category_id', cat.id));
        }
        if (renamed) check(await c.rpc('rename_category', { p_old: name, p_new: cat.name }));
        if (Object.keys(patch).length) check(await c.from('categories').update({ color: cat.color, kind: cat.kind, group_id: cat.group_id || null }).eq('id', cat.id));
      });
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  return (
    <Modal title="Modifier la catégorie" onClose={onClose}>
      <form className="formgrid flat" onSubmit={save}>
        <div className="form">
          <input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} disabled={locked} required aria-label="Nom" />
          <Tag name={f.name || 'Aperçu'} color={f.color} />
        </div>
        {locked
          ? <span className="hint" style={{ margin: 0 }}>{KIND_LABEL[cat.kind]} : le nom et la nature sont fixes.</span>
          : (
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Nature">
              <option value="expense">Dépense</option>
              <option value="income">Revenu</option>
            </select>
          )}
        <label className="fld"><span><Term k="groupe">Groupe</Term> (schéma de flux)</span>
          <select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })}>
            <option value="">Aucun groupe</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        {potOptions.length > 0 && (
          <label className="fld"><span>Pot lié (paie par défaut les opérations de cette catégorie)</span>
            <select value={f.pot} onChange={(e) => setF({ ...f, pot: e.target.value })} disabled={locked}>
              <option value="">Aucun pot</option>
              {potOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
        )}
        <Colors value={f.color} onPick={(color) => setF({ ...f, color })} />
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>Enregistrer</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Modal>
  );
}
