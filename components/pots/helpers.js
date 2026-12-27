'use client';
import { eur, monthLabel } from '../../lib/format.js';

// Niveau de la tirelire : moyenne de l'avancement des sous-objectifs qui ont un objectif ;
// sinon avancement vers l'objectif du pot ; sinon base de 5 000 € (2 500 € = tirelire à moitié pleine).
export const BASE_TARGET = 5000;

export const clamp01 = (x) => Math.max(0, Math.min(1, x));

export const fillOf = (pot) => {
  const goals = pot.kids.filter((k) => Number(k.target) > 0);
  if (goals.length) return goals.reduce((s, k) => s + clamp01(k.balance / Number(k.target)), 0) / goals.length;
  return clamp01(pot.total / (Number(pot.target) > 0 ? Number(pot.target) : BASE_TARGET));
};

export const monthsLeft = (iso) => Math.max(1, Math.ceil((new Date(iso + 'T00:00:00Z') - new Date()) / (30.44 * 86400000)));

export function goalInfo(pot, bal) {
  if (!pot.target) return pot.target_date ? `avant ${monthLabel(pot.target_date.slice(0, 7))}` : 'Sans objectif';
  const parts = [`${Math.max(0, Math.round((bal / pot.target) * 100))} % de ${eur(pot.target)}`];
  if (pot.target_date) {
    const late = new Date(pot.target_date + 'T00:00:00Z') < new Date();
    const missing = pot.target - bal;
    parts.push(late ? 'échéance dépassée' : `avant ${monthLabel(pot.target_date.slice(0, 7))}`);
    if (!late && missing > 0) parts.push(`≈ ${eur(missing / monthsLeft(pot.target_date))}/mois`);
  }
  return parts.join(' · ');
}
