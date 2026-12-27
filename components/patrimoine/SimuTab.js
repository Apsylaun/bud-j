'use client';
import { useMemo, useState } from 'react';
import { CLASSES, project, r2 } from '../../lib/wealth.js';
import { eur } from '../../lib/format.js';
import { colorOf } from '../../lib/categories.js';
import { Seg } from '../Filters.js';
import Term from '../Term.js';
import { TrendLines } from '../Charts.js';
import { parseDecimal as num } from '../../lib/utils.js';

export const DEFAULT_RATE = { 'Liquidité': 2, 'Actions': 7, 'Obligations': 3, 'Immobilier': 3, 'Alternatif': 5 };

export function SimuTab({ d, lat }) {
  const classTotals = useMemo(() => {
    const t = {};
    for (const a of d.assets) t[a.asset_class] = (t[a.asset_class] || 0) + (lat[a.id] ? lat[a.id].value : 0);
    return t;
  }, [d.assets, lat]);
  const total = r2(Object.values(classTotals).reduce((s, v) => s + v, 0));

  const [mode, setMode] = useState('global');
  const [years, setYears] = useState('20');
  const [infl, setInfl] = useState('2');
  const [glob, setGlob] = useState({ start: String(total), rate: '4', monthly: '0' });
  const [cls, setCls] = useState(() => Object.fromEntries(CLASSES.map((c) => [c, { start: String(r2(classTotals[c] || 0)), rate: String(DEFAULT_RATE[c]), monthly: '0' }])));

  const rows = mode === 'global'
    ? [{ label: 'Patrimoine', start: num(glob.start), rate: num(glob.rate), monthly: num(glob.monthly) }]
    : CLASSES.map((c) => ({ label: c, start: num(cls[c].start), rate: num(cls[c].rate), monthly: num(cls[c].monthly) }));
  const n = Math.min(Math.max(Math.round(num(years)), 1), 60);
  const res = useMemo(() => project(rows, n, num(infl)), [mode, glob, cls, n, infl]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = [
    { key: 'total', label: 'Valeur', color: '#2E7D5B' },
    { key: 'invested', label: 'Capital versé', color: '#7A8FA6', dash: '5 4' },
    ...(mode === 'classe' ? rows.map((r, i) => ({ key: `r${i}`, label: r.label, color: colorOf(r.label) })) : []),
  ];
  const inp = (obj, set, key, label) => (
    <input type="text" inputMode="decimal" className="num" value={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.value })} aria-label={label} />
  );

  return (
    <>
      <Seg value={mode} onChange={setMode} options={[['global', 'Global'], ['classe', 'Par classe']]} />
      <div className="simglobal" style={{ margin: '14px 0' }}>
        <label className="fld"><span>Durée (années)</span><input type="text" inputMode="numeric" className="num" value={years} onChange={(e) => setYears(e.target.value)} /></label>
        <label className="fld"><span><Term k="inflation">Inflation</Term> (% par an)</span><input type="text" inputMode="decimal" className="num" value={infl} onChange={(e) => setInfl(e.target.value)} /></label>
      </div>

      {mode === 'global' ? (
        <div className="simglobal">
          <label className="fld"><span>Capital de départ (€)</span>{inp(glob, setGlob, 'start', 'Capital de départ')}</label>
          <label className="fld"><span><Term k="rendement">Rendement</Term> (% par an)</span>{inp(glob, setGlob, 'rate', 'Rendement annuel')}</label>
          <label className="fld"><span>Versement (€ par mois)</span>{inp(glob, setGlob, 'monthly', 'Versement mensuel')}</label>
        </div>
      ) : (
        CLASSES.map((c) => (
          <div className="simrow" key={c}>
            <span className="simname"><i className="dot" style={{ background: colorOf(c) }} /> {c}</span>
            <label className="fld"><span>Capital de départ (€)</span>{inp(cls[c], (v) => setCls({ ...cls, [c]: v }), 'start', `Capital ${c}`)}</label>
            <label className="fld"><span><Term k="rendement">Rendement</Term> (% par an)</span>{inp(cls[c], (v) => setCls({ ...cls, [c]: v }), 'rate', `Rendement ${c}`)}</label>
            <label className="fld"><span>Versement (€ par mois)</span>{inp(cls[c], (v) => setCls({ ...cls, [c]: v }), 'monthly', `Versement ${c}`)}</label>
          </div>
        ))
      )}
      {mode === 'classe' && <p className="hint">Les capitaux de départ reprennent la valeur actuelle de chaque classe ; tu peux les modifier pour simuler un autre scénario.</p>}

      <div className="strip" style={{ marginTop: 14 }}>
        <div><span>Valeur à {n} ans</span><b>{eur(res.final)}</b></div>
        <div><span><Term k="capitalverse">Capital versé</Term></span><b>{eur(res.invested)}</b></div>
        <div><span><Term k="interets">Intérêts</Term></span><b className="pos">{eur(res.gain)}</b></div>
      </div>
      <p className="hint">En euros d’aujourd’hui (inflation {num(infl)} %) : {eur(res.real)}.</p>
      <div className="panel">
        <TrendLines data={res.data} series={series} xKey="year" xFormat={(y) => `${y} an${y > 1 ? 's' : ''}`} />
      </div>
      <p className="hint">Hypothèses : rendement annuel net constant, intérêts composés chaque mois, versements en fin de mois. Simulation indicative, pas une prévision.</p>
    </>
  );
}
