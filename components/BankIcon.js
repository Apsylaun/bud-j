'use client';
import { useState } from 'react';

export const bankSlug = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const initials = (name) => String(name || '?').split(/[\s’'-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

// Fichiers candidats : nom complet puis préfixes (« axa-epargne » → « axa »).
function candidates(slug) {
  const w = slug.split('-');
  const out = [];
  for (let n = w.length; n >= 1; n--) out.push(w.slice(0, n).join('-'));
  return out;
}

// Logo de la banque (public/banks/<nom>.png) ; à défaut, pastille aux initiales.
export default function BankIcon({ bank, size = 20 }) {
  const [i, setI] = useState(0);
  if (!bank) return null;
  const slug = bankSlug(bank);
  if (!slug) return null;
  const list = candidates(slug);
  return i >= list.length ? (
    <span className="bankico fb" title={bank} style={{ width: size, height: size, fontSize: Math.max(8, size * 0.42), background: `hsl(${hue(slug)} 55% 88%)` }}>{initials(bank)}</span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="bankico" src={`/banks/${list[i]}.png`} alt={bank} title={bank} width={size} height={size} onError={() => setI(i + 1)} />
  );
}
