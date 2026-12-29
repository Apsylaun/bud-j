'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { categoryList, groupList, SWATCHES } from '../../lib/categories.js';
import { pushUndo } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { Tag } from '../Tag.js';
import Colors from '../Colors.js';
import Modal from '../Modal.js';
import { check } from './helpers.js';

// Groupe de catégories : nom, couleur et catégories membres.
export function GroupModal({ group, onClose, onSaved }) {
  const isNew = !group;
  const cats = categoryList();
  const [f, setF] = useState({ name: group ? group.name : '', color: group ? group.color : SWATCHES[4], members: cats.filter((c) => group && c.group_id === group.id).map((c) => c.name) });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (n) => setF((x) => ({ ...x, members: x.members.includes(n) ? x.members.filter((m) => m !== n) : [...x.members, n] }));

  async function save(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const sb = getSupabase();
      const name = f.name.trim();
      if (!name) throw new Error('Le nom ne peut pas être vide.');
      const prevMembers = cats.filter((c) => group && c.group_id === group.id).map((c) => c.name);
      let gid;
      if (isNew) {
        const sort = groupList().reduce((m, g) => Math.max(m, g.sort || 0), 0) + 1;
        const { data, error } = await sb.from('category_groups').insert({ name, color: f.color, sort }).select('id').single();
        if (error) throw error;
        gid = data.id;
      } else {
        gid = group.id;
        check(await sb.from('category_groups').update({ name, color: f.color }).eq('id', gid));
      }
      const removed = prevMembers.filter((n) => !f.members.includes(n));
      if (removed.length) check(await sb.from('categories').update({ group_id: null }).in('name', removed));
      if (f.members.length) check(await sb.from('categories').update({ group_id: gid }).in('name', f.members));
      pushUndo(isNew ? `Création du groupe « ${name} »` : `Modification du groupe « ${group.name} »`, async () => {
        const c = getSupabase();
        if (isNew) { check(await c.from('category_groups').delete().eq('id', gid)); return; }
        check(await c.from('category_groups').update({ name: group.name, color: group.color }).eq('id', gid));
        if (f.members.length) check(await c.from('categories').update({ group_id: null }).in('name', f.members));
        if (prevMembers.length) check(await c.from('categories').update({ group_id: gid }).in('name', prevMembers));
      });
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  return (
    <Modal title={isNew ? 'Nouveau groupe' : 'Modifier le groupe'} onClose={onClose}>
      <form className="formgrid flat" onSubmit={save}>
        <div className="form">
          <input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="ex : Vie quotidienne" required aria-label="Nom du groupe" />
          <span className="tag" style={{ '--c': f.color }}>{f.name || 'Aperçu'}</span>
        </div>
        <Colors value={f.color} onPick={(color) => setF({ ...f, color })} />
        <span className="hint" style={{ margin: 0 }}>Catégories du groupe (une catégorie n’appartient qu’à un groupe) :</span>
        <div className="chk">
          {cats.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={f.members.includes(c.name)} onChange={() => toggle(c.name)} />
              <Tag name={c.name} color={c.color} />
              {c.group && !f.members.includes(c.name) && (!group || c.group_id !== group.id) ? <span className="muted">dans « {c.group} »</span> : null}
            </label>
          ))}
        </div>
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>Enregistrer</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Modal>
  );
}
