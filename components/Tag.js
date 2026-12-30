'use client';
import { colorOf, pastel, CATEGORY_SEP } from '../lib/categories.js';

export function Tag({ name, color, children }) {
  return <span className="tag" style={{ '--c': color ? pastel(color) : colorOf(name) }}>{children || name}</span>;
}

// Pastille cliquable : un <select> transparent recouvre le tag (menu natif, pratique sur mobile).
export function TagSelect({ value, onChange, options, placeholder = 'À catégoriser' }) {
  const list = value && !options.includes(value) ? [value, ...options] : options;
  let k = 0;
  return (
    <span className="tagsel">
      {value ? <Tag name={value} /> : <span className="tag todo">{placeholder}</span>}
      <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Catégorie">
        <option value="">{placeholder}</option>
        {list.map((n) => (n === CATEGORY_SEP ? <option key={`sep${k++}`} disabled>──────────</option> : <option key={n} value={n}>{n}</option>))}
      </select>
    </span>
  );
}
