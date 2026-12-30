import { getSupabase } from './supabase.js';
import { fetchAll, loadBalanceHistory } from './data.js';

// Réconciliation avec les soldes de la banque : entre deux soldes connus d'un compte (d0 → d1),
// la somme des opérations doit égaler la variation du solde. Retourne les écarts par compte et par mois (mois du solde le plus récent).
export async function loadGaps() {
  const [hist, tx] = await Promise.all([
    loadBalanceHistory(),
    fetchAll((a, b) => getSupabase().from('transactions').select('account_id,date,amount').order('date').order('id').range(a, b)),
  ]);
  const byAcc = {};
  for (const t of tx) (byAcc[t.account_id] = byAcc[t.account_id] || []).push(t);
  const gaps = [];
  for (const [acc, pts] of Object.entries(hist)) {
    for (let i = 1; i < pts.length; i++) {
      const [p0, p1] = [pts[i - 1], pts[i]];
      const sum = (byAcc[acc] || []).filter((t) => t.date > p0.date && t.date <= p1.date).reduce((s, t) => s + Number(t.amount), 0);
      const gap = Math.round((p1.value - p0.value - sum) * 100) / 100;
      if (Math.abs(gap) > 0.01) gaps.push({ account_id: acc, month: p1.date.slice(0, 7), gap, from: p0.date, to: p1.date });
    }
  }
  return gaps;
}
