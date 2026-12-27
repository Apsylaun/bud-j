'use client';
import { useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { updateRow } from '../../lib/data.js';
import { TYPES, CLASSES, TYPE_CLASS, r2 } from '../../lib/wealth.js';
import { pushUndo, snapshotOf } from '../../lib/undo.js';
import { friendly } from '../../lib/errors.js';
import Modal from '../Modal.js';
import Term from '../Term.js';
import { ZONES, PRESETS, CONF_LABEL, suggestPreset, cleanGeo } from '../../lib/geo.js';
import { parseDecimal as num, isoToday as today } from '../../lib/utils.js';

export function AssetModal({ asset, accounts, latest, onClose, onSaved }) {
  const a = asset || {};
  const [f, setF] = useState({
    name: a.name || '', type: a.asset_type || 'ETF', cls: a.asset_class || 'Actions',
    account: a.account_id || (asset ? '' : (accounts[0] ? accounts[0].id : '')),
    isin: a.isin || '', ticker: a.ticker || '',
    qty: a.quantity != null ? String(a.quantity) : '', pru: '', invested: a.invested != null ? String(a.invested) : '',
    value: asset && latest ? String(latest.value) : '', date: today(),
    geo: Object.fromEntries(ZONES.map((z) => [z, a.geo && a.geo[z] != null ? String(a.geo[z]) : ''])),
  });
  const geoSum = ZONES.reduce((s, z) => s + (Number(String(f.geo[z]).replace(',', '.')) || 0), 0);
  const suggested = suggestPreset({ name: f.name, isin: f.isin, ticker: f.ticker });
  const applyPreset = (p) => set({ geo: Object.fromEntries(ZONES.map((z) => [z, p.geo[z] != null ? String(p.geo[z]) : ''])) });
  const value0 = asset && latest ? String(latest.value) : '';
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const acc = accounts.find((x) => x.id === f.account);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (!acc && !asset) throw new Error('Choisis un compte (à créer dans Réglages › Comptes si besoin).');
      const sb = getSupabase();
      const invested = f.invested !== '' ? num(f.invested) : f.qty !== '' && f.pru !== '' ? r2(num(f.qty) * num(f.pru)) : null;
      const row = {
        name: f.name.trim(), asset_type: f.type, asset_class: f.cls,
        account_id: acc ? acc.id : null,
        holder: acc ? acc.envelope : (asset ? asset.holder : null),
        account_kind: acc ? acc.account_kind : (asset ? asset.account_kind : 'Investissement'),
        isin: f.isin.trim() || null, ticker: f.ticker.trim() || null, quantity: f.qty !== '' ? num(f.qty) : null, invested,
        geo: cleanGeo(Object.fromEntries(ZONES.map((z) => [z, Number(String(f.geo[z]).replace(',', '.')) || 0]))),
      };
      if (asset) {
        const before = snapshotOf(asset, row);
        const { error } = await sb.from('assets').update(row).eq('id', asset.id);
        if (error) throw error;
        // Valeur corrigée à la main : relevé à la date choisie (mis à jour s'il existe déjà ce jour-là, sinon ajouté).
        let valueUndo = null;
        if (f.value !== '' && (f.value !== value0 || (latest && f.date !== latest.date))) {
          const nv = num(f.value);
          const ex = await sb.from('asset_values').select('id,value').eq('asset_id', asset.id).eq('date', f.date).limit(1);
          if (ex.error) throw ex.error;
          if (ex.data && ex.data.length) {
            const old = ex.data[0];
            const r = await sb.from('asset_values').update({ value: nv }).eq('id', old.id);
            if (r.error) throw r.error;
            valueUndo = async () => { const x = await getSupabase().from('asset_values').update({ value: old.value }).eq('id', old.id); if (x.error) throw x.error; };
          } else {
            const r = await sb.from('asset_values').insert({ asset_id: asset.id, date: f.date, value: nv }).select('id').single();
            if (r.error) throw r.error;
            valueUndo = async () => { const x = await getSupabase().from('asset_values').delete().eq('id', r.data.id); if (x.error) throw x.error; };
          }
        }
        pushUndo(`Modification de « ${asset.name} »`, async () => { await updateRow('assets', asset.id, before); if (valueUndo) await valueUndo(); });
      } else {
        const { data, error } = await sb.from('assets').insert(row).select('id').single();
        if (error) throw error;
        if (f.value !== '') {
          const r = await sb.from('asset_values').insert({ asset_id: data.id, date: f.date, value: num(f.value) });
          if (r.error) throw r.error;
        }
        pushUndo('Ajout d’actif', async () => { const x = await getSupabase().from('assets').delete().eq('id', data.id); if (x.error) throw x.error; });
      }
      onSaved();
    } catch (e2) { setErr(friendly(e2)); setBusy(false); }
  }

  return (
    <Modal title={asset ? 'Modifier l’actif' : 'Nouvel actif'} onClose={onClose}>
      <form className="formgrid flat" onSubmit={submit}>
        <label className="fld"><span>Compte</span>
          <select value={f.account} onChange={(e) => set({ account: e.target.value })} required={!asset}>
            {asset && <option value="">Aucun compte lié</option>}
            {accounts.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.bank}</option>)}
          </select>
        </label>
        {accounts.length === 0 && <p className="hint" style={{ margin: 0 }}>Aucun compte : crée-en un dans Réglages › Comptes (nom, banque, type d’enveloppe).</p>}
        {acc && (
          <p className="hint" style={{ margin: 0 }}>
            <Term k="banque">Banque</Term> : {acc.bank} · <Term k="enveloppe">Enveloppe</Term> : {acc.envelope || '–'} · <Term k="typecompte">Type de compte</Term> : {acc.account_kind}. Hérités du compte.
          </p>
        )}
        <label className="fld"><span>Nom de l’actif</span><input type="text" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="ex : ETF MSCI World" required /></label>
        <div className="form">
          <label className="fld"><span>Type d’actif</span>
            <select value={f.type} onChange={(e) => set({ type: e.target.value, cls: TYPE_CLASS[e.target.value] })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          <label className="fld"><span><Term k="classe">Classe</Term></span>
            <select value={f.cls} onChange={(e) => set({ cls: e.target.value })}>{CLASSES.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
        </div>
        {(
          <div className="form">
            <label className="fld"><span>{asset ? 'Valeur (€) — correction manuelle' : 'Valeur actuelle (€)'}</span><input type="text" inputMode="decimal" className="num" value={f.value} onChange={(e) => set({ value: e.target.value })} /></label>
            <label className="fld"><span>À la date du</span><input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
          </div>
        )}
        <div className="form">
          <label className="fld"><span>Quantité</span><input type="text" inputMode="decimal" className="num" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /></label>
          <label className="fld"><span><Term k="pru">PRU</Term> (€)</span><input type="text" inputMode="decimal" className="num" value={f.pru} onChange={(e) => set({ pru: e.target.value })} /></label>
          <label className="fld"><span><Term k="investi">Investi</Term> (€)</span><input type="text" inputMode="decimal" className="num" value={f.invested} onChange={(e) => set({ invested: e.target.value })} /></label>
        </div>
        <p className="hint" style={{ margin: 0 }}>« Investi » vide : calculé avec quantité × PRU. Il sert à la <Term k="plusvalue">+/- value</Term>.</p>
        <details>
          <summary>Cours automatiques (plus tard)</summary>
          <div className="form" style={{ marginTop: 8 }}>
            <label className="fld"><span><Term k="isin">ISIN</Term></span><input type="text" value={f.isin} onChange={(e) => set({ isin: e.target.value })} /></label>
            <label className="fld"><span>Ticker</span><input type="text" value={f.ticker} onChange={(e) => set({ ticker: e.target.value })} /></label>
          </div>
        </details>
        <details>
          <summary>Exposition géographique{geoSum > 0 ? ` (${Math.round(geoSum * 10) / 10} %)` : ''}</summary>
          <div style={{ marginTop: 8 }}>
            <div className="form">
              <label className="fld"><span>Préréglage (approximatif)</span>
                <select value="" onChange={(e) => { const p = PRESETS.find((x) => x.id === e.target.value); if (p) applyPreset(p); }}>
                  <option value="">{suggested ? `Suggestion : ${suggested.label}` : 'Choisir un préréglage…'}</option>
                  {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}{p.conf === 'estime' ? ' (à vérifier)' : ''}</option>)}
                </select>
              </label>
              {suggested && <button type="button" className="btn ghost sm" onClick={() => applyPreset(suggested)}>Appliquer la suggestion</button>}
            </div>
            {suggested && <p className="hint">{CONF_LABEL[suggested.conf]}.{suggested.note ? ` ${suggested.note}` : ''}</p>}
            <div className="form" style={{ marginTop: 8 }}>
              {ZONES.map((z) => (
                <label className="fld" key={z}><span>{z} (%)</span>
                  <input type="text" inputMode="decimal" value={f.geo[z]} onChange={(e) => set({ geo: { ...f.geo, [z]: e.target.value } })} />
                </label>
              ))}
            </div>
            <p className={'hint' + (geoSum > 0 && Math.abs(geoSum - 100) > 0.6 ? ' neg' : '')}>Total : {Math.round(geoSum * 10) / 10} % {geoSum > 0 && Math.abs(geoSum - 100) > 0.6 ? '— devrait faire 100 %' : ''}</p>
          </div>
        </details>
        {err && <p className="err">{err}</p>}
        <div className="form">
          <button className="btn" disabled={busy}>{asset ? 'Enregistrer' : 'Ajouter l’actif'}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </Modal>
  );
}
