'use client';
import { useMemo, useState } from 'react';
import { flatNodes, balanceSeries, r2 } from '../../lib/pots.js';
import { eur, monthLabel } from '../../lib/format.js';
import PotModal from '../PotModal.js';
import { TrendLines } from '../Charts.js';
import { PigCard } from './PigCard.js';
import { PotDetail } from './PotDetail.js';

export function ViewTab({ d, tree, reload }) {
  const [selId, setSelId] = useState(null);
  const [adding, setAdding] = useState(false);
  const sel = tree.find((m) => m.id === selId);
  const total = r2(tree.reduce((s, m) => s + m.total, 0));
  const nodes = flatNodes(tree);
  const negatives = nodes.filter((n) => n.balance < 0).length;
  const last = d.months.find((m) => m.closed);
  const series = useMemo(() => balanceSeries(tree, d.entries), [tree, d.entries]);
  const lines = [...tree.map((m) => ({ key: m.name, label: m.name, color: m.color })), { key: 'Total', label: 'Total', color: '#7A8FA6', dash: '5 4' }];
  if (sel) return <PotDetail pot={sel} d={d} reload={reload} onBack={() => setSelId(null)} />;
  return (
    <>
      <div className="strip">
        <div><span>Total des pots</span><b>{eur(total)}</b></div>
        <div><span>{last ? `Clôturé ${monthLabel(last.month)}` : 'Dernier mois clôturé'}</span><b>{last ? eur(last.surplus) : '–'}</b></div>
        <div><span>Pots en négatif</span><b className={negatives ? 'neg' : ''}>{negatives}</b></div>
      </div>
      {d.liquid !== null && (
        <p className={'hint' + (d.liquid - total < 0 ? ' neg' : '')}>
          Liquidités du patrimoine : {eur(d.liquid)} · Liquidités − pots : {eur(d.liquid - total)}.
          {d.liquid - total < 0 ? ' Les pots dépassent tes liquidités : vérifie les soldes saisis.' : ' Les pots sont virtuels : cet écart est l’argent non affecté.'}
        </p>
      )}
      <div className="cardhead" style={{ marginTop: 28 }}>
        <h2 style={{ margin: 0 }}>Pots</h2>
        <button className="btn" onClick={() => setAdding(true)}>+ Ajouter un pot</button>
      </div>
      <div className="pigs">{tree.map((m) => <PigCard key={m.id} pot={m} onOpen={() => setSelId(m.id)} />)}</div>
      <p className="hint">Touche un pot pour voir son contenu, ses sous-objectifs, son évolution et ses mouvements. Remplissage : part de l’objectif, ou taille relative au plus gros pot sans objectif.</p>
      <h2>Évolution</h2>
      <div className="panel"><TrendLines data={series} series={lines} /></div>
      {adding && <PotModal pot={null} mains={tree} sortBase={d.pots.length} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </>
  );
}
