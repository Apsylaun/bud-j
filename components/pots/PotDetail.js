'use client';
import { useMemo, useState } from 'react';
import { getSupabase } from '../../lib/supabase.js';
import { KIND_LABEL, pickSubgoal, potSeries, potLabel } from '../../lib/pots.js';
import { eur, dateFr, monthLabel } from '../../lib/format.js';
import PotModal from '../PotModal.js';
import Term from '../Term.js';
import { pushUndo } from '../../lib/undo.js';
import PigBank from '../PigBank.js';
import { TrendLines } from '../Charts.js';
import { parseDecimal as num } from '../../lib/utils.js';
import { BASE_TARGET, clamp01, fillOf, goalInfo } from './helpers.js';

export function PotDetail({ pot, d, reload, onBack }) {
  const [limit, setLimit] = useState(30);
  const [f, setF] = useState({ name: '', target: '', date: '' });
  const [msg, setMsg] = useState('');
  const [editPot, setEditPot] = useState(null);
  const kids = pot.kids;
  const names = useMemo(() => Object.fromEntries([[pot.id, 'Non affecté'], ...kids.map((k) => [k.id, potLabel(k)])]), [pot, kids]);
  const entries = useMemo(
    () => d.entries.filter((e) => names[e.pot_id]).sort((a, b) => b.date.localeCompare(a.date)),
    [d.entries, names]
  );
  const series = useMemo(() => potSeries(pot, d.entries), [pot, d.entries]);
  const next = pickSubgoal(kids, d.entries, new Date().toISOString().slice(0, 10), null);
  const kidsSorted = [...kids].sort((a, b) => (a.target_date || '9').localeCompare(b.target_date || '9'));
  const kidFill = (k) => clamp01(k.balance / (Number(k.target) > 0 ? Number(k.target) : BASE_TARGET));
  const lines = [
    { key: 'Total', label: 'Total', color: pot.color },
    ...(kids.length ? [{ key: 'Non affecté', label: 'Non affecté', color: '#B7BEC7', dash: '5 4' }] : []),
    ...kids.map((k) => ({ key: k.name, label: k.name, color: k.color })),
  ];

  async function addKid(e) {
    e.preventDefault(); setMsg('');
    const { data, error } = await getSupabase().from('pots').insert({
      name: f.name.trim(), parent_id: pot.id, target: f.target ? num(f.target) : null,
      target_date: f.date || null, sort: d.pots.length,
    }).select('id').single();
    if (error) return setMsg(error.message);
    pushUndo('Ajout de sous-objectif', async () => { const r = await getSupabase().from('pots').delete().eq('id', data.id); if (r.error) throw r.error; });
    setF({ name: '', target: '', date: '' }); reload();
  }

  return (
    <>
      <button className="btn ghost sm" onClick={onBack}>← Tous les pots</button>
      <div className="potheader">
        <div className="potleft">
          <h2>{potLabel(pot)}</h2>
          <PigBank fill={fillOf(pot)} color={pot.color} negative={pot.total < 0} label={`Pot ${pot.name}`} size="min(340px, 80vw)" />
          <p className="hint">{goalInfo(pot, pot.total)}</p>
          <button className="btn ghost" onClick={() => setEditPot(pot)}>Modifier le pot</button>
        </div>
        <div className="potright">
          <h2>Contenu</h2>
          <div className="contentbox">
            <span className="lbl">Total</span>
            <b className={'bigamt' + (pot.total < 0 ? ' neg' : '')}>{eur(pot.total, 2)}</b>
            <div className="sub">
              <div><span><Term k="nonaffecte">Non affecté</Term></span><b className={pot.own < 0 ? 'neg' : ''}>{eur(pot.own)}</b></div>
              <div><span><Term k="sousobjectif">Sous-objectifs</Term></span><b>{kids.length}</b></div>
            </div>
          </div>
        </div>
      </div>

      <h2 className="titlec"><Term k="sousobjectif">Objectifs</Term></h2>
      {kids.length === 0 && <p className="muted titlec">Aucun sous-objectif. Ajoutes-en un ci-dessous : il recevra les versements de ce pot jusqu’à son échéance.</p>}
      <div className="minipigs">
        {kidsSorted.map((k) => (
          <button className="minipig" key={k.id} onClick={() => setEditPot(k)} title="Modifier le sous-objectif">
            <PigBank fill={kidFill(k)} color={k.color} negative={k.balance < 0} label={`Sous-objectif ${k.name}`} size={104} />
            <span style={{ fontWeight: 600 }}>{potLabel(k)}</span>
            <b className={k.balance < 0 ? 'neg' : ''}>{eur(k.balance, 2)}</b>
            <small>{goalInfo(k, k.balance)}</small>
            {next && next.id === k.id && <small>reçoit les prochains versements</small>}
          </button>
        ))}
      </div>
      <form className="form center-block" onSubmit={addKid} style={{ marginTop: 14, justifyContent: 'center' }}>
        <input type="text" placeholder="Nouveau sous-objectif" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <input type="text" inputMode="decimal" className="num" placeholder="Objectif €" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} />
        <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Échéance" />
        <button className="btn">Ajouter</button>
      </form>
      {msg && <p className="err titlec">{msg}</p>}
      <p className="hint titlec">Chaque versement mensuel va au sous-objectif non atteint dont l’échéance est la plus proche ; sans sous-objectif éligible, il reste dans « Non affecté ».</p>
      {editPot && <PotModal pot={editPot} orig={d.pots.find((x) => x.id === editPot.id) || editPot} hasEntries={d.entries.some((e) => e.pot_id === editPot.id)} onClose={() => setEditPot(null)} onSaved={() => { setEditPot(null); reload(); }} />}

      <h2 className="titlec">Évolution</h2>
      <div className="panel"><TrendLines data={series} series={lines} /></div>

      <h2 className="titlec">Détails</h2>
      {entries.length === 0 && <p className="muted titlec">Aucun mouvement.</p>}
      <div className="center-block">
        {entries.slice(0, limit).map((e) => (
          <div className="item" key={e.id}>
            <span>
              {dateFr(e.date)} {KIND_LABEL[e.kind]}
              <span className="muted"> {e.kind === 'alloc' ? monthLabel(e.month) : e.note || ''}</span>
              {kids.length > 0 && <span className="badge">{names[e.pot_id]}</span>}
            </span>
            <span className={'amt' + (e.amount > 0 ? ' pos' : '')}>{eur(e.amount, 2)}</span>
          </div>
        ))}
      </div>
      {entries.length > limit && <button className="btn ghost more" onClick={() => setLimit((l) => l + 30)}>Afficher plus</button>}
    </>
  );
}
