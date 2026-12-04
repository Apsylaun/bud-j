import { norm } from './rules.js';

const dayGap = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
const words = (label) => new Set(norm(label || '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d+$/.test(w)));

// Libellés proches : au moins la moitié des mots du plus court se retrouvent dans l'autre.
export function similarLabels(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return norm(a || '') === norm(b || '');
  let common = 0;
  for (const w of A) if (B.has(w)) common += 1;
  return common / Math.min(A.size, B.size) >= 0.5;
}

// Doublons potentiels : même compte, même montant, dates à 2 jours ou moins, libellés proches.
// Retourne Map(id → [opérations jumelles]) pour les opérations non encore confirmées (dup_ok).
export function findDuplicates(txs) {
  const buckets = new Map();
  for (const t of txs) {
    const k = `${t.account_id}|${Number(t.amount).toFixed(2)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(t);
  }
  const out = new Map();
  const link = (a, b) => { if (!a.dup_ok) { if (!out.has(a.id)) out.set(a.id, []); out.get(a.id).push(b); } };
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const s = [...list].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length && dayGap(s[i].date, s[j].date) <= 2; j++) {
        if (s[i].dup_ok && s[j].dup_ok) continue;
        if (!similarLabels(s[i].label, s[j].label)) continue;
        link(s[i], s[j]); link(s[j], s[i]);
      }
    }
  }
  return out;
}
