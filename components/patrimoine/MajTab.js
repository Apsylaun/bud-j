'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { updateRow } from '../../lib/data.js';
import { pushUndo } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import { eur, dateFr } from '../../lib/format.js';
import { parseDecimal as num, isoToday as today } from '../../lib/utils.js';

export function MajTab({ d, lat, reload }) {
  const [date, setDate] = useState(today());
  const [vals, setVals] = useState({});
  const [inv, setInv] = useState({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setMsg('');
    try {
      const sb = getSupabase();
      const rows = d.assets.filter((a) => (vals[a.id] ?? '') !== '').map((a) => ({ asset_id: a.id, date, value: num(vals[a.id]) }));
      if (rows.length) {
        const { error } = await sb.from('asset_values').upsert(rows, { onConflict: 'asset_id,date' });
        if (error) throw error;
      }
      for (const a of d.assets) {
        if ((inv[a.id] ?? '') === '') continue;
        const { error } = await sb.from('assets').update({ invested: num(inv[a.id]) }).eq('id', a.id);
        if (error) throw error;
      }
      const prevInv = d.assets.filter((a) => (inv[a.id] ?? '') !== '').map((a) => [a.id, a.invested]);
      const prevVals = rows.map((r) => ({ r, old: d.values.find((v) => v.asset_id === r.asset_id && v.date === date) }));
      pushUndo(`Relevé du ${dateFr(date)}`, async () => {
        const c = getSupabase();
        for (const { r, old } of prevVals) {
          const x = old ? await c.from('asset_values').upsert({ asset_id: r.asset_id, date, value: Number(old.value) }, { onConflict: 'asset_id,date' }) : await c.from('asset_values').delete().eq('asset_id', r.asset_id).eq('date', date);
          if (x.error) throw x.error;
        }
        for (const [id, invested] of prevInv) await updateRow('assets', id, { invested });
      });
      setVals({}); setInv({}); setMsg(`${rows.length} valeur(s) enregistrée(s) au ${dateFr(date)}.`);
      await reload();
    } catch (e) { setMsg(friendly(e)); }
    setBusy(false);
  }

  if (!d.assets.length) return <p className="muted">Ajoute d’abord des actifs.</p>;
  return (
    <>
      <p className="hint">Saisis la valeur de chaque ligne à une date (un relevé mensuel suffit). Laisse vide ce qui n’a pas changé. Le montant investi est facultatif : à renseigner si tu as versé de l’argent.</p>
      <div className="form" style={{ marginBottom: 8 }}>
        <label className="muted" htmlFor="md">Date du relevé</label>
        <input id="md" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {d.assets.map((a) => {
        const l = lat[a.id];
        const bal = a.account_id ? d.balances[a.account_id] : null;
        return (
          <div className="item" key={a.id}>
            <div>
              {a.name}<span className="muted"> · {a.accountName}</span>
              <div className="muted">{l ? `Dernière valeur ${eur(l.value, 2)} au ${dateFr(l.date)}` : 'Aucune valeur'}</div>
              {bal && <button className="btn ghost" style={{ minHeight: 30, padding: '2px 8px', marginTop: 4 }} onClick={() => setVals({ ...vals, [a.id]: String(bal.balance) })}>Solde importé {eur(bal.balance, 2)} au {dateFr(bal.date)}</button>}
            </div>
            <span className="form">
              <input type="text" inputMode="decimal" className="num" placeholder="Valeur €" value={vals[a.id] ?? ''} onChange={(e) => setVals({ ...vals, [a.id]: e.target.value })} aria-label={`Valeur ${a.name}`} />
              <input type="text" inputMode="decimal" className="num" placeholder={a.invested != null ? `Investi ${a.invested}` : 'Investi €'} value={inv[a.id] ?? ''} onChange={(e) => setInv({ ...inv, [a.id]: e.target.value })} aria-label={`Investi ${a.name}`} />
            </span>
          </div>
        );
      })}
      {msg && <div className="warn">{msg}</div>}
      <p><button className="btn" disabled={busy} onClick={save}>Enregistrer le relevé</button></p>
    </>
  );
}
