'use client';
import { useRef, useState } from 'react';

// Cellule modifiable par double-clic : Entrée valide, Échap annule.
export function Editable({ value, display, type = 'text', options, onSave, className = '', title, style }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const cancelled = useRef(false);
  const start = () => { cancelled.current = false; setV(value); setEdit(true); };
  const commit = (nv) => {
    if (cancelled.current) return;
    setEdit(false);
    if (String(nv) !== String(value)) onSave(nv);
  };
  if (!edit) return <span className={className} style={style} title={title} onDoubleClick={start}>{display}</span>;
  const cls = `inl ${className}`;
  if (type === 'select') {
    return (
      <select autoFocus style={style} className={cls} value={v} onChange={(e) => commit(e.target.value)} onBlur={() => setEdit(false)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  const keys = (e) => {
    if (e.key === 'Escape') { cancelled.current = true; setEdit(false); }
    else if (e.key === 'Enter' && !(type === 'textarea' && e.shiftKey)) { e.preventDefault(); commit(v); }
  };
  const common = { autoFocus: true, style, className: cls, value: v, onChange: (e) => setV(e.target.value), onBlur: () => commit(v), onKeyDown: keys };
  if (type === 'textarea') return <textarea {...common} rows={Math.min(5, Math.max(2, Math.ceil(v.length / 38)))} />;
  return <input {...common} type={type === 'number' ? 'text' : type} inputMode={type === 'number' ? 'decimal' : undefined} />;
}
