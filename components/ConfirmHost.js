'use client';
import { useEffect, useState } from 'react';
import { registerConfirmHost } from '../lib/confirm.js';
import Modal from './Modal.js';

// Monté une fois dans le Shell : affiche les demandes de confirmation de confirmAsk().
export default function ConfirmHost() {
  const [req, setReq] = useState(null);
  const [typed, setTyped] = useState('');
  useEffect(() => registerConfirmHost((r) => { setTyped(''); setReq(r); }), []);
  if (!req) return null;
  const done = (ok) => { req.resolve(ok); setReq(null); };
  const need = req.requireText ? req.requireText.trim().toLowerCase() : '';
  const okTyped = !need || typed.trim().toLowerCase() === need;
  return (
    <Modal title={req.title || 'Confirmer'} onClose={() => done(false)}>
      <div className="formgrid flat">
        <p style={{ margin: 0 }}>{req.message}</p>
        {need && (
          <label className="fld"><span>Pour confirmer, tape « {req.requireText} »</span>
            <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
          </label>
        )}
        <div className="form">
          <button className={'btn' + (req.danger === false ? '' : ' danger')} disabled={!okTyped} onClick={() => done(true)}>{req.confirmLabel || 'Supprimer'}</button>
          <button className="btn ghost" onClick={() => done(false)}>Annuler</button>
        </div>
      </div>
    </Modal>
  );
}
