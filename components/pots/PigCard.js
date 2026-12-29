'use client';
import { potLabel } from '../../lib/pots.js';
import { eur } from '../../lib/format.js';
import PigBank from '../PigBank.js';
import { fillOf, goalInfo } from './helpers.js';

export function PigCard({ pot, onOpen }) {
  const bal = pot.total;
  return (
    <button className="pig" onClick={onOpen} aria-label={`Ouvrir le pot ${pot.name}`}>
      <PigBank fill={fillOf(pot)} color={pot.color} negative={bal < 0} label={`Pot ${pot.name}`} size={136} />
      <span className="pname">{potLabel(pot)}</span>
      <b className={bal < 0 ? 'neg' : ''}>{eur(bal)}</b>
      <small>{goalInfo(pot, bal)}</small>
      {pot.kids.length > 0 && <small>{pot.kids.length} sous-objectif{pot.kids.length > 1 ? 's' : ''}</small>}
    </button>
  );
}
