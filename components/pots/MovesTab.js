'use client';
import { useEffect, useMemo, useState } from 'react';
import { rpc, flatNodes, r2 } from '../../lib/pots.js';
import { eur } from '../../lib/format.js';
import { pushUndo } from '../../lib/undo.js';
import { parseDecimal as num } from '../../lib/utils.js';

export function MovesTab({ d, tree, reload }) {
  const nodes = useMemo(() => flatNodes(tree), [tree]);
  const [mv, setMv] = useState({ from: '', to: '', amount: '', note: '' });
  const [open, setOpen] = useState({});
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const o = {};
    for (const e of d.entries) if (e.kind === 'opening') o[e.pot_id] = String(e.amount);
    setOpen(o);
  }, [d.entries]);

  const from = nodes.find((n) => n.id === mv.from);
  const after = from ? r2(from.balance - num(mv.amount)) : null;

  async function move(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      const mvd = { from: mv.from, to: mv.to, amount: num(mv.amount) };
      await rpc('move_between_pots', { p_from: mv.from, p_to: mv.to, p_amount: num(mv.amount), p_note: mv.note || null });
      pushUndo('Déplacement entre pots', () => rpc('move_between_pots', { p_from: mvd.to, p_to: mvd.from, p_amount: mvd.amount, p_note: 'Annulation' }));
      setMv({ from: '', to: '', amount: '', note: '' }); setMsg('Mouvement enregistré.'); await reload();
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  }
  async function saveOpening() {
    setBusy(true); setMsg('');
    try {
      await rpc('set_pot_opening', { p_date: date, p_balances: nodes.map((n) => ({ pot_id: n.id, amount: num(open[n.id] ?? 0) })) });
      setMsg('Soldes initiaux enregistrés.'); await reload();
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  }

  return (
    <>
      {msg && <div className="warn">{msg}</div>}
      <h2>Déplacer des fonds</h2>
      <form className="form" onSubmit={move}>
        <select value={mv.from} onChange={(e) => setMv({ ...mv, from: e.target.value })} required aria-label="Depuis">
          <option value="">Depuis…</option>
          {nodes.map((n) => <option key={n.id} value={n.id}>{n.label} ({eur(n.balance)})</option>)}
        </select>
        <select value={mv.to} onChange={(e) => setMv({ ...mv, to: e.target.value })} required aria-label="Vers">
          <option value="">Vers…</option>
          {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </select>
        <input type="text" inputMode="decimal" className="num" placeholder="Montant" value={mv.amount} onChange={(e) => setMv({ ...mv, amount: e.target.value })} required />
        <input type="text" placeholder="Note (optionnel)" value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} />
        <button className="btn" disabled={busy}>Déplacer</button>
      </form>
      {after !== null && after < 0 && <p className="warn">« {from.label} » passera à {eur(after, 2)}.</p>}
      <p className="hint">Pot → sous-objectif : réserve une part d’un pot pour un sous-objectif (un voyage précis, un placement). Le total du pot ne change pas.</p>

      <h2>Soldes initiaux</h2>
      <div className="form">
        <label className="muted" htmlFor="od">Date d’ouverture</label>
        <input id="od" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {nodes.map((n) => (
        <div className="item" key={n.id}>
          <span>{n.label}</span>
          <input type="text" inputMode="decimal" className="num" placeholder="0" value={open[n.id] ?? ''} onChange={(e) => setOpen({ ...open, [n.id]: e.target.value })} aria-label={`Solde initial ${n.label}`} />
        </div>
      ))}
      <p><button className="btn" disabled={busy} onClick={saveOpening}>Enregistrer les soldes initiaux</button></p>
    </>
  );
}
