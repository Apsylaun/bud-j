'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { loadTransactions } from '../../lib/data.js';
import { rpc, fundedByTx, monthBounds, lastMonths, monthSurplus, r2, pickSubgoal, potLabel } from '../../lib/pots.js';
import { eur, monthLabel } from '../../lib/format.js';
import Term from '../Term.js';
import { pushUndo } from '../../lib/undo.js';
import { confirmAsk } from '../../lib/confirm.js';
import { parseDecimal as num } from '../../lib/utils.js';

export function MonthTab({ d, tree, reload }) {
  const months = useMemo(() => lastMonths(24), []);
  const [month, setMonth] = useState(months[1]);
  const [txs, setTxs] = useState([]);
  const [pcts, setPcts] = useState({});
  const [base, setBase] = useState('now');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const mi = months.indexOf(month);
  const row = d.months.find((m) => m.month === month);
  const byId = useMemo(() => Object.fromEntries(d.accounts.map((a) => [a.id, a])), [d.accounts]);
  const funded = useMemo(() => fundedByTx(d.entries), [d.entries]);

  useEffect(() => {
    let off = false;
    const { from, to } = monthBounds(month);
    loadTransactions({ from, to, select: 'id,account_id,date,amount,category' })
      .then((t) => { if (!off) setTxs(t); }).catch((e) => { if (!off) setMsg(e.message); });
    return () => { off = true; };
  }, [month]);

  useEffect(() => {
    const prev = d.months.filter((m) => m.month < month).sort((a, b) => b.month.localeCompare(a.month))[0];
    setPcts((row && row.pcts) || (prev && prev.pcts) || {});
    setBase('now'); setMsg('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, d.months]);

  const monthEnd = monthBounds(month).to;
  const subDest = (m) => pickSubgoal(m.kids, d.entries, monthEnd, month);
  const cur = monthSurplus(txs, byId, funded);
  const snapDiffers = row && row.surplus !== null && Math.abs(Number(row.surplus) - cur.net) > 0.005;
  const surplus = snapDiffers && base === 'snap' ? Number(row.surplus) : cur.net;
  const mains = tree.filter((m) => m.role !== 'rest');
  const rest = tree.find((m) => m.role === 'rest');
  const sumPct = mains.reduce((s, m) => s + num(pcts[m.id] ?? 0), 0);
  const restPct = r2(100 - sumPct);
  const clean = Object.fromEntries(mains.map((m) => [m.id, num(pcts[m.id] ?? 0)]).filter(([, v]) => v > 0));

  async function run(fn, args, ok) {
    setBusy(true); setMsg('');
    try {
      const prev = row ? { closed: row.closed, surplus: row.surplus, pcts: row.pcts } : null;
      await rpc(fn, args);
      pushUndo(fn === 'close_pot_month' ? `Clôture de ${monthLabel(month)}` : `Réouverture de ${monthLabel(month)}`, async () => {
        if (prev && prev.closed) await rpc('close_pot_month', { p_month: month, p_surplus: Number(prev.surplus), p_pcts: prev.pcts });
        else await rpc('reopen_pot_month', { p_month: month });
      });
      setMsg(ok); await reload();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }

  // Garde-fou : un mois non terminé ou avec des opérations non catégorisées donne un excédent provisoire.
  async function close() {
    const issues = [];
    if (month >= months[0]) issues.push('ce mois n’est pas terminé');
    if (cur.todo > 0) issues.push(`${cur.todo} opération${cur.todo > 1 ? 's' : ''} non catégorisée${cur.todo > 1 ? 's' : ''}`);
    if (issues.length && !(await confirmAsk({ title: 'Clôturer quand même ?', message: `L’excédent sera provisoire : ${issues.join(' et ')}. Tu pourras recalculer le mois ensuite.`, confirmLabel: 'Clôturer' }))) return;
    run('close_pot_month', { p_month: month, p_surplus: r2(surplus), p_pcts: clean }, row && row.closed ? 'Mois recalculé.' : 'Mois clôturé.');
  }

  return (
    <>
      <div className="monthnav">
        <h2>
          Répartition
          <button className="btn ghost sm" onClick={() => setMonth(months[mi + 1])} disabled={mi >= months.length - 1} aria-label="Mois précédent">‹</button>
          <span>{monthLabel(month)}{row && row.closed ? ' ✓' : ''}</span>
          <button className="btn ghost sm" onClick={() => setMonth(months[mi - 1])} disabled={mi <= 0} aria-label="Mois suivant">›</button>
          {row && row.closed && snapDiffers ? <span className="badge" title="L’excédent actuel diffère de celui de la clôture"> ⚠ écart {eur(cur.net - Number(row.surplus), 0)}</span> : null}
        </h2>
      </div>
      <p className="hint">Excédent = revenus − dépenses de tes comptes perso (virements vers le commun inclus), hors dépenses payées par un pot. ✓ = mois clôturé.</p>

      <div className="strip">
        <div><span>Revenus</span><b>{eur(cur.income)}</b></div>
        <div><span>Dépenses</span><b>{eur(cur.expense)}</b></div>
        <div><span><Term k="excedent">Excédent</Term></span><b className={cur.net >= 0 ? 'pos' : 'neg'}>{eur(cur.net)}</b></div>
      </div>
      {cur.todo > 0 && <div className="warn">{cur.todo} opération{cur.todo > 1 ? 's' : ''} non catégorisée{cur.todo > 1 ? 's' : ''} ce mois : l’excédent est approximatif. <Link href="/transactions?todo=1">Catégoriser</Link></div>}
      {snapDiffers && (
        <div className="form" style={{ margin: '12px 0' }}>
          <span className="muted">Excédent clôturé : {eur(row.surplus, 2)} · actuel : {eur(cur.net, 2)}. Base du recalcul :</span>
          <select value={base} onChange={(e) => setBase(e.target.value)}>
            <option value="now">actuel ({eur(cur.net)})</option>
            <option value="snap">clôturé ({eur(row.surplus)})</option>
          </select>
        </div>
      )}

      <p className="hint">Déplace les curseurs : « Reste » prend le solde. Chaque part alimente d’abord le sous-objectif non atteint dont l’échéance est la plus proche (→).</p>
      {surplus < 0 ? (
        <p className="warn">Déficit de {eur(-surplus, 2)} : il sera débité du pot Imprévu. Les pourcentages ne s’appliquent pas.</p>
      ) : null}
      {mains.map((m) => {
        const val = num(pcts[m.id] ?? 0);
        const dest = subDest(m);
        return (
          <div className="sliderrow" key={m.id}>
            <span><i className="dot" style={{ background: m.color }} /> {potLabel(m)}{dest && <span className="muted"> → {dest.emoji ? `${dest.emoji} ` : ''}{dest.name}</span>}</span>
            <span className="muted">{surplus > 0 ? eur((surplus * val) / 100, 2) : ''}</span>
            <b>{val} %</b>
            <input type="range" min="0" max="100" step="0.5" value={val} aria-label={`Part ${m.name}`} className="gauge" style={{ '--c': m.color, '--p': `${val}%` }}
              onChange={(e) => setPcts({ ...pcts, [m.id]: Math.min(Number(e.target.value), val + Math.max(0, restPct)) })} />
          </div>
        );
      })}
      {rest && (
        <div className="sliderrow">
          <span><i className="dot" style={{ background: '#6B6B6B' }} /> {potLabel(rest)} <span className="muted">(le solde)</span>{subDest(rest) && <span className="muted"> → {subDest(rest).emoji ? `${subDest(rest).emoji} ` : ''}{subDest(rest).name}</span>}</span>
          <span className="muted">{surplus > 0 ? eur((surplus * Math.max(restPct, 0)) / 100, 2) : ''}</span>
          <b className={restPct < 0 ? 'neg' : ''}>{restPct} %</b>
          <input type="range" min="0" max="100" step="0.5" value={Math.max(0, restPct)} disabled readOnly aria-label={`Part ${rest.name} (solde, non ajustable)`} className="gauge rest" style={{ '--c': '#6B6B6B', '--p': `${Math.max(0, restPct)}%` }} />
        </div>
      )}
      {restPct < 0 && <p className="err">Le total dépasse 100 %.</p>}
      {msg && <div className="warn">{msg}</div>}
      <div className="form" style={{ marginTop: 12 }}>
        <button className="btn" disabled={busy || restPct < 0} onClick={close}>
          {row && row.closed ? 'Recalculer et enregistrer' : 'Clôturer le mois'}
        </button>
      </div>
      <p className="hint">Pour réajuster une allocation passée : navigue jusqu’au mois avec ‹ ›, modifie les %, puis « Recalculer et enregistrer ». Les soldes de tous les pots sont mis à jour.</p>
    </>
  );
}
