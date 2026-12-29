'use client';
import { useMemo, useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { TYPE_CLASS, r2, guessType } from '../../lib/wealth.js';
import { readPositionsFile } from '../../lib/positions.js';
import { friendly } from '../../lib/errors.js';
import { eur } from '../../lib/format.js';
import Modal from '../Modal.js';
import Term from '../Term.js';
import { isoToday as today } from '../../lib/utils.js';

// Regroupe les lignes d'un même ISIN (quantités, valeurs et montants investis additionnés).
export function mergeByIsin(list) {
  const m = new Map();
  for (const p of list) {
    const x = m.get(p.isin);
    if (!x) { m.set(p.isin, { ...p }); continue; }
    x.quantity += p.quantity; x.value = r2(x.value + p.value);
    x.invested = x.invested != null && p.invested != null ? r2(x.invested + p.invested) : null;
    x.price = p.price ?? x.price;
  }
  return [...m.values()];
}

export function ImportModal({ accounts, assets, lat, onClose, onDone }) {
  const [accountId, setAccountId] = useState(accounts[0] ? accounts[0].id : '');
  const [date, setDate] = useState(today());
  const [closeMissing, setCloseMissing] = useState(true);
  const [pos, setPos] = useState(null);
  const [fileName, setFileName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const acc = accounts.find((x) => x.id === accountId);

  async function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setErr(''); setPos(null); setFileName(f.name);
    try { setPos(mergeByIsin(await readPositionsFile(f))); } catch (x) { setErr(x.message); }
  }

  const inAcc = assets.filter((a) => a.account_id === accountId);
  const plan = useMemo(
    () => (pos ? pos.map((p) => ({ ...p, existing: inAcc.find((a) => a.isin === p.isin) || null })) : []),
    [pos, assets, accountId] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const absent = pos ? inAcc.filter((a) => a.isin && !pos.some((p) => p.isin === a.isin) && lat[a.id] && lat[a.id].value > 0) : [];
  const total = r2(plan.reduce((s, p) => s + p.value, 0));

  async function run() {
    setBusy(true); setErr('');
    try {
      const sb = getSupabase();
      const toCreate = plan.filter((p) => !p.existing);
      let created = [];
      if (toCreate.length) {
        const rows = toCreate.map((p) => {
          const type = guessType(p.name);
          return { name: p.name, asset_type: type, asset_class: TYPE_CLASS[type], account_id: acc.id, holder: acc.envelope, account_kind: acc.account_kind, isin: p.isin, quantity: p.quantity, invested: p.invested };
        });
        const r = await sb.from('assets').insert(rows).select('id,isin');
        if (r.error) throw r.error;
        created = r.data;
      }
      for (const p of plan.filter((x) => x.existing)) {
        const r = await sb.from('assets').update({ quantity: p.quantity, invested: p.invested }).eq('id', p.existing.id);
        if (r.error) throw r.error;
      }
      const values = plan.map((p) => ({
        asset_id: p.existing ? p.existing.id : created.find((c) => c.isin === p.isin).id,
        date, value: p.value, price: p.price, source: 'manual',
      }));
      if (closeMissing) for (const a of absent) values.push({ asset_id: a.id, date, value: 0, source: 'manual' });
      const r = await sb.from('asset_values').upsert(values, { onConflict: 'asset_id,date' });
      if (r.error) throw r.error;
      onDone(`${plan.length} position(s) importée(s) dans « ${acc.name} » (${toCreate.length} nouvelle(s))${closeMissing && absent.length ? `, ${absent.length} soldée(s)` : ''}.`);
    } catch (e) { setErr(friendly(e)); setBusy(false); }
  }

  return (
    <Modal title="Importer un portefeuille" onClose={onClose}>
      <div className="formgrid flat">
        <label className="fld"><span>Compte de destination</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.bank}</option>)}
          </select>
        </label>
        {accounts.length === 0 && <p className="hint" style={{ margin: 0 }}>Crée d’abord un compte (ex. « PEA », enveloppe PEA) dans Réglages › Comptes.</p>}
        <label className="fld"><span>Date de valorisation</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <input type="file" accept=".xlsx,.csv" onChange={onFile} disabled={!acc} />
        <p className="hint" style={{ margin: 0 }}>Export Bourse Direct (.xlsx ou .csv : Nom, <Term k="isin">ISIN</Term>, Quantité, <Term k="pru">PRU</Term>, Valorisation). Les lignes déjà présentes (même ISIN, même compte) sont mises à jour.</p>
        {err && <p className="err">{err}</p>}
        {pos && (
          <>
            <p className="muted" style={{ margin: 0 }}>{fileName} : {plan.length} position(s), valorisation {eur(total, 2)}.</p>
            <div className="scroll-x">
              <table className="prev"><tbody>
                {plan.slice(0, 40).map((p) => (
                  <tr key={p.isin}>
                    <td>{p.name}<br /><span className="muted">{p.isin} · {p.existing ? 'mise à jour' : 'nouveau'}</span></td>
                    <td>{p.quantity} × {p.price != null ? eur(p.price, 2) : '–'}</td>
                    <td>{eur(p.value, 2)}</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
            {absent.length > 0 && (
              <label className="check">
                <input type="checkbox" checked={closeMissing} onChange={(e) => setCloseMissing(e.target.checked)} />
                Solder les {absent.length} ligne(s) absente(s) du fichier : {absent.map((a) => a.name).join(', ')}
              </label>
            )}
          </>
        )}
        <div className="form">
          <button className="btn" disabled={busy || !pos || !acc} onClick={run}>{busy ? 'Import…' : 'Importer'}</button>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </Modal>
  );
}
