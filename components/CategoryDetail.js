'use client';
import { useMemo } from 'react';
import Modal from './Modal.js';
import BankIcon from './BankIcon.js';
import { Tag } from './Tag.js';
import { eur, dateFr } from '../lib/format.js';
import { colorOf } from '../lib/categories.js';
import { stripCard } from '../lib/parsers.js';

const cut = (s, n = 30) => (s.length > n ? `${s.slice(0, n)}…` : s);

// Dépenses d'une catégorie (ou de toutes les catégories d'un groupe) sur la période filtrée.
export default function CategoryDetail({ title, isGroup, cats, rows, txById, accById, periodLabel, onClose }) {
  const items = useMemo(() => rows
    .filter((r) => r.kind === 'expense' && cats.includes(r.category))
    .map((r) => ({ r, t: txById[r.id] }))
    .sort((a, b) => b.r.date.localeCompare(a.r.date)), [rows, cats, txById]);
  const total = items.reduce((s, x) => s + x.r.value, 0);
  const subs = useMemo(() => {
    const m = new Map();
    for (const x of items) m.set(x.r.category, (m.get(x.r.category) || 0) + x.r.value);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [items]);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="formgrid flat">
        <p className="hint" style={{ margin: 0 }}>{isGroup ? 'Groupe' : 'Catégorie'} · {periodLabel} · {items.length} opération{items.length > 1 ? 's' : ''} · <b>{eur(total, 2)}</b></p>
        {isGroup && subs.length > 1 && (
          <div className="catgrid">{subs.map(([c, v]) => <span key={c}><Tag name={c} color={colorOf(c)} /> {eur(v)}</span>)}</div>
        )}
        <div className="scroll-x" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
          <table className="pivot">
            <tbody>
              {items.map(({ r, t }) => {
                const a = t ? accById[t.account_id] : null;
                return (
                  <tr key={r.id}>
                    <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{dateFr(r.date)}</td>
                    <td style={{ textAlign: 'left' }} title={t ? stripCard(t.label) : ''}>{t ? cut(stripCard(t.label)) : '—'}{isGroup && subs.length > 1 ? <> <Tag name={r.category} color={colorOf(r.category)} /></> : null}</td>
                    <td>{a ? <BankIcon bank={a.bank} size={16} /> : null}</td>
                    <td className={r.value < 0 ? 'pos' : ''}><b>{eur(r.value, 2)}</b></td>
                  </tr>
                );
              })}
              {items.length === 0 && <tr><td>Aucune opération.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
