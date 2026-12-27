'use client';
import { useEffect, useMemo, useState } from 'react';
import { sortedCategories } from '../../lib/categories.js';
import { stripCard } from '../../lib/parsers.js';
import { suggestPattern } from '../../lib/rules.js';
import { eur, dateFr } from '../../lib/format.js';
import { Tag } from '../Tag.js';
import Modal from '../Modal.js';

// Fenêtre d'ajout / modification d'une opération (commentaire et règle de catégorisation inclus).
// File de catégorisation : une opération à la fois, avec les catégories en gros boutons (adapté au mobile).
export function CatQueue({ ids, txs, accounts, onPick, onClose }) {
  const byId = useMemo(() => Object.fromEntries(txs.map((x) => [x.id, x])), [txs]);
  const [i, setI] = useState(0);
  const [rule, setRule] = useState(false);
  const [pattern, setPattern] = useState('');
  const [busy, setBusy] = useState(false);
  const t = byId[ids[i]];
  useEffect(() => { setRule(false); setPattern(t ? suggestPattern(t.label) : ''); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const sc = sortedCategories();
  const acc = t ? accounts.find((a) => a.id === t.account_id) : null;
  async function pick(name) {
    setBusy(true);
    try { await onPick(t, name, rule ? pattern : null); setI((n) => n + 1); } finally { setBusy(false); }
  }
  const btn = (c) => <button key={c.name} type="button" className="catbtn" disabled={busy} onClick={() => pick(c.name)}><Tag name={c.name} color={c.color} /></button>;
  return (
    <Modal title={t ? `Catégoriser · ${i + 1}/${ids.length}` : 'Catégoriser'} onClose={onClose}>
      {!t ? (
        <div className="formgrid flat"><p style={{ margin: 0 }}>Terminé : {ids.length} opération{ids.length > 1 ? 's' : ''} passée{ids.length > 1 ? 's' : ''} en revue.</p><button className="btn" onClick={onClose}>Fermer</button></div>
      ) : (
        <div className="formgrid flat">
          <div className="item">
            <span><b>{stripCard(t.label)}</b><br /><span className="muted">{dateFr(t.date)}{acc ? ` · ${acc.name}` : ''}</span></span>
            <span className={'amt ' + (t.amount < 0 ? 'neg' : 'pos')}>{eur(t.amount, 2)}</span>
          </div>
          <div className="catgrid">
            {sc.normal.map(btn)}
            {sc.normal.length > 0 && sc.pots.length > 0 && <span className="chipsep" aria-hidden="true" />}
            {sc.pots.map(btn)}
          </div>
          <label className="check"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} /> Créer une règle pour les libellés contenant :</label>
          {rule && <input type="text" value={pattern} onChange={(e) => setPattern(e.target.value)} aria-label="Motif de la règle" />}
          <div className="form">
            <button className="btn ghost" disabled={i === 0 || busy} onClick={() => setI(i - 1)}>← Précédent</button>
            <button className="btn ghost" disabled={busy} onClick={() => setI(i + 1)}>Passer →</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
