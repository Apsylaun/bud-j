'use client';
import { useEffect, useId, useState } from 'react';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Sankey,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Legend, AreaChart, Area,
} from 'recharts';
import { colorOf } from '../lib/categories.js';
import { eur, monthLabel, dateFr } from '../lib/format.js';

const TIP = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)' };
const TICK = { fontSize: 12, fill: 'var(--muted)' };
const Empty = () => <p className="muted pad">Aucune donnée sur cette sélection.</p>;
const short = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1).replace('.0', '')} k` : v);

// Dégradé de chaque part (couleur plus claire → couleur pleine).
function SliceDefs({ id, data }) {
  return (
    <defs>
      {data.map((d, i) => {
        const c = d.color || colorOf(d.name);
        return (
          <linearGradient key={d.name} id={`${id}-${i}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={c} stopOpacity={0.55} /><stop offset="100%" stopColor={c} stopOpacity={1} />
          </linearGradient>
        );
      })}
    </defs>
  );
}
const gid = (raw) => String(raw).replace(/[^a-zA-Z0-9]/g, '');

// Camembert plein (sans anneau), légende compacte : pastille, nom, part. Cliquable si onSelect.
const PIE_COLORS = ['#7FB2E5', '#F4A0C4', '#7FCBA5', '#F4B183', '#B7A4E3', '#E6C96B', '#9AD0D0', '#E8A0A0', '#A8C686', '#D6A2E8', '#C9A7A0', '#8FA9D9'];
export function AssetPie({ data, total, onSelect, height = 300 }) {
  const colorAt = (d, i) => d.color || PIE_COLORS[i % PIE_COLORS.length];
  const sum = data.reduce((s, d) => s + d.value, 0);
  if (!sum) return <Empty />;
  const top = data.slice(0, 12);
  const rest = data.slice(12).reduce((s, d) => s + d.value, 0);
  return (
    <div className="assetpie">
      <div className="assetpie-chart">
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={0} outerRadius="94%" paddingAngle={1} stroke="var(--bg)" strokeWidth={1.5} isAnimationActive={false}
            onClick={(d) => onSelect && d && onSelect(d.name)} style={onSelect ? { cursor: 'pointer' } : undefined}>
            {data.map((d, i) => <Cell key={d.name} fill={colorAt(d, i)} />)}
          </Pie>
          <Tooltip formatter={(v) => eur(v)} contentStyle={TIP} />
        </PieChart>
      </ResponsiveContainer>
      </div>
      <div className="assetpie-side">
      <ul className="legend">
        {top.map((d, i) => (
          <li key={d.name} className={onSelect ? 'clickable' : ''} role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined}
            onClick={() => onSelect && onSelect(d.name)} onKeyDown={(e) => { if (onSelect && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(d.name); } }}>
            <i style={{ background: colorAt(d, i) }} />
            <span className="nm" title={d.name}>{d.name}</span>
            <b>{Math.round((d.value / sum) * 1000) / 10} %</b>
          </li>
        ))}
        {rest > 0 && <li className="muted"><i style={{ background: 'var(--line)' }} /><span className="nm">Autres</span><b>{Math.round((rest / sum) * 1000) / 10} %</b></li>}
      </ul>
      {total != null && <p className="hint">Total : {eur(total)}</p>}
      </div>
    </div>
  );
}

export function CategoryPie({ data, onSelect }) {
  const uid = gid(useId());
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <Empty />;
  return (
    <div className="pie">
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <SliceDefs id={`pie${uid}`} data={data} />
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="92%" paddingAngle={1} stroke="none" isAnimationActive={false}
            onClick={(d) => onSelect && d && onSelect(d.name)} style={onSelect ? { cursor: 'pointer' } : undefined}>
            {data.map((d, i) => <Cell key={d.name} fill={`url(#pie${uid}-${i})`} />)}
          </Pie>
          <Tooltip formatter={(v) => eur(v)} contentStyle={TIP} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="legend">
        {data.map((d) => (
          <li key={d.name} className={onSelect ? 'clickable' : ''} role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined}
            onClick={() => onSelect && onSelect(d.name)} onKeyDown={(e) => { if (onSelect && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(d.name); } }}>
            <i style={{ background: d.color || colorOf(d.name) }} />
            <span>{d.name}</span>
            <b>{eur(d.value)}</b>
            <em>{Math.round((d.value / total) * 100)} %</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SankeyNode({ x, y, width, height, payload, onSelect }) {
  const left = payload.depth === 0;
  return (
    <g style={onSelect && payload.depth > 0 ? { cursor: 'pointer' } : undefined} onClick={() => onSelect && payload.depth > 0 && onSelect(payload.name)}>
      <rect x={x} y={y} width={width} height={height} fill={colorOf(payload.name)} rx={2} />
      <text
        x={left ? x - 6 : x + width + 6} y={y + height / 2} dy="0.35em" fontSize={12}
        textAnchor={left ? 'end' : 'start'} fill="var(--ink)"
        stroke="var(--surface)" strokeWidth={3} paintOrder="stroke"
      >
        {payload.name} {payload.name === 'Déficit' ? '−' : ''}{eur(payload.value)}
      </text>
    </g>
  );
}

// Flux coloré : dégradé de la couleur de la source vers celle de la cible, comme la courbe du patrimoine.
function SankeyLink({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, index, payload }) {
  const id = `sl${index}`;
  const c1 = colorOf(payload && payload.source && payload.source.name), c2 = colorOf(payload && payload.target && payload.target.name);
  // sourceY / targetY sont déjà au centre du flux dans recharts : pas de décalage supplémentaire.
  const sy = sourceY, ty = targetY;
  return (
    <g>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={sourceX} y1="0" x2={targetX} y2="0">
          <stop offset="0%" stopColor={c1} stopOpacity="0.62" />
          <stop offset="100%" stopColor={c2} stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <path d={`M${sourceX},${sy} C${sourceControlX},${sy} ${targetControlX},${ty} ${targetX},${ty}`} fill="none" stroke={`url(#${id})`} strokeWidth={linkWidth} />
    </g>
  );
}

export function FlowSankey({ data, onSelect }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [full]);
  if (!data) return <Empty />;
  const base = Math.max(420, data.nodes.length * 46);
  const height = full ? Math.max(base, (typeof window !== 'undefined' ? window.innerHeight : 800) - 90) : base;
  return (
    <div className={full ? 'sankey-full' : ''}>
      <div className="sankey-bar">
        <button className="btn ghost sm" onClick={() => setFull(!full)} aria-label={full ? 'Quitter le plein écran' : 'Afficher en plein écran'}>{full ? '✕ Fermer' : '⤢ Plein écran'}</button>
      </div>
      <div className="scroll-x">
        <div style={{ minWidth: full ? 900 : 620 }}>
          <ResponsiveContainer width="100%" height={height}>
            <Sankey
              data={data} nodePadding={34} nodeWidth={10} iterations={64}
              margin={{ top: 8, right: 170, bottom: 8, left: 130 }}
              link={<SankeyLink />}
              node={<SankeyNode onSelect={onSelect} />}
            >
              <Tooltip formatter={(v) => eur(v)} contentStyle={TIP} />
            </Sankey>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

export function TrendLines({ data, series, xKey = 'month', xFormat = monthLabel }) {
  const uid = gid(useId());
  if (!data.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={300}>
      <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`tl${uid}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.32} /><stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey={xKey} tickFormatter={xFormat} tick={TICK} />
        <YAxis width={48} tickFormatter={short} tick={TICK} />
        <Tooltip labelFormatter={xFormat} formatter={(v) => eur(v)} contentStyle={TIP} />
        <Legend />
        {series.map((s, i) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} fill={`url(#tl${uid}-${i})`}
            strokeWidth={2} strokeDasharray={s.dash} dot={{ r: 3 }} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function PivotTable({ data, onSelect }) {
  const { months, income, expense, tot, grand } = data;
  if (!months.length) return <Empty />;
  const cell = (v) => (v ? eur(v) : '–');
  const lines = (list, clickable) => list.map((o) => (
    <tr key={o.name}>
      <td className={clickable && onSelect ? 'clickable' : ''} onClick={() => clickable && onSelect && onSelect(o.name)}>{o.name}</td>
      {months.map((m) => <td key={m}>{cell(o.values[m])}</td>)}
      <td><b>{eur(o.total)}</b></td>
    </tr>
  ));
  const sumRow = (label, key, cls) => (
    <tr className={cls}>
      <td>{label}</td>
      {months.map((m) => <td key={m} className={tot[key][m] < 0 ? 'neg' : ''}>{eur(tot[key][m])}</td>)}
      <td className={grand[key] < 0 ? 'neg' : ''}>{eur(grand[key])}</td>
    </tr>
  );
  const sec = (t) => <tr className="sec"><td colSpan={months.length + 2}>{t}</td></tr>;
  return (
    <div className="scroll-x">
      <table className="pivot">
        <thead>
          <tr><th>Catégorie</th>{months.map((m) => <th key={m}>{monthLabel(m)}</th>)}<th>Total</th></tr>
        </thead>
        <tbody>
          {income.length > 0 && sec('Revenus')}{lines(income, false)}
          {expense.length > 0 && sec('Dépenses')}{lines(expense, true)}
          {sumRow('Total revenus', 'income', 'sum')}
          {sumRow('Total dépenses', 'expense', 'sum')}
          {sumRow('Solde', 'net', 'sum')}
        </tbody>
      </table>
    </div>
  );
}

export function WealthChart({ data, long }) {
  if (!data.length) return <Empty />;
  const fmt = (d) => (long ? monthLabel(d.slice(0, 7)) : `${d.slice(8)}/${d.slice(5, 7)}`);
  return (
    <ResponsiveContainer width="100%" height={250}>
      <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="wfill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={fmt} tick={TICK} minTickGap={28} />
        <YAxis width={52} tickFormatter={short} tick={TICK} domain={['auto', 'auto']} />
        <Tooltip labelFormatter={dateFr} formatter={(v) => eur(v)} contentStyle={TIP} />
        <Area type="stepAfter" dataKey="total" name="Patrimoine" stroke="var(--accent)" strokeWidth={1.8} fill="url(#wfill)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// Anneau avec total au centre et liste des parts (barres pointillées).
export function Donut({ data, total, label = 'Total', flat = false, onSelect }) {
  const uidD = gid(useId());
  const sum = data.reduce((s, d) => s + d.value, 0);
  if (!sum) return <Empty />;
  return (
    <div className="donutwrap">
      <div className="donutbox">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            {!flat && <SliceDefs id={`dn${uidD}`} data={data} />}
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="72%" outerRadius="100%" paddingAngle={1.5} stroke="none" isAnimationActive={false}
              onClick={(d) => onSelect && d && onSelect(d.name)} style={onSelect ? { cursor: 'pointer' } : undefined}>
              {data.map((d, i) => <Cell key={d.name} fill={flat ? (d.color || colorOf(d.name)) : `url(#dn${uidD}-${i})`} />)}
            </Pie>
            <Tooltip formatter={(v) => eur(v)} contentStyle={TIP} />
          </PieChart>
        </ResponsiveContainer>
        <div className="donutcenter"><b>{eur(total)}</b><span>{label}</span></div>
      </div>
      <div className="rank">
        {data.slice(0, 10).map((d) => (
          <div className={'rankrow' + (onSelect ? ' clickable' : '')} key={d.name} role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined}
            onClick={() => onSelect && onSelect(d.name)} onKeyDown={(e) => { if (onSelect && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(d.name); } }}>
            <span className="nm" title={d.name}>{d.name}</span>
            <span className="bar"><i style={{ '--c': d.color || colorOf(d.name), width: `${(d.value / sum) * 100}%` }} /></span>
            <em>{((d.value / sum) * 100).toFixed(1).replace('.', ',')} %</em>
          </div>
        ))}
      </div>
    </div>
  );
}
