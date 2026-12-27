'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadAccounts } from '../../lib/data.js';
import { loadPots, loadEntries, loadPotMonths, ensureDefaultPots, ownBalances, buildTree, r2 } from '../../lib/pots.js';
import { registerExtraColors } from '../../lib/categories.js';
import { onDataChange } from '../../lib/undo.js';
import { Seg } from '../../components/Filters.js';
import Picto from '../../components/Picto.js';
import { loadAssets, loadValues, groupValues, latest } from '../../lib/wealth.js';
import { ViewTab } from '../../components/pots/ViewTab.js';
import { MonthTab } from '../../components/pots/MonthTab.js';
import { MovesTab } from '../../components/pots/MovesTab.js';

'use client';

const TABS = [['vue', 'Vue'], ['mois', 'Mois'], ['mouvements', 'Mouvements']];

export default function Pots() {
  const [tab, setTab] = useState('vue');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');

  const reload = useCallback(async () => {
    try {
      const [pots, entries, months, accounts, w] = await Promise.all([
        loadPots(), loadEntries(), loadPotMonths(), loadAccounts(),
        Promise.all([loadAssets(), loadValues()]).catch(() => null),
      ]);
      registerExtraColors(Object.fromEntries(pots.filter((x) => x.color).map((x) => [x.name, x.color])));
      let liquid = null;
      if (w && w[0].length) {
        const lat = latest(groupValues(w[1]));
        liquid = r2(w[0].filter((a) => a.asset_class === 'Liquidité').reduce((s, a) => s + (lat[a.id] ? lat[a.id].value : 0), 0));
      }
      setD({ pots, entries, months, accounts, liquid }); setErr('');
    } catch (e) {
      setErr(/schema cache|does not exist/i.test(e.message || '') ? 'Tables absentes : exécute supabase/002_pots.sql dans Supabase.' : e.message);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => onDataChange(reload), [reload]);

  const own = useMemo(() => (d ? ownBalances(d.entries) : {}), [d]);
  const tree = useMemo(() => (d ? buildTree(d.pots, own) : []), [d, own]);

  if (err) return <><h1><Picto name="pots" />Pots</h1><p className="err">{err}</p></>;
  if (!d) return <><h1><Picto name="pots" />Pots</h1><p className="muted">Chargement…</p></>;
  if (d.pots.length === 0) {
    return (
      <>
        <h1><Picto name="pots" />Pots</h1>
        <p>Aucun pot. Crée les pots par défaut (Voyage, Investissement, Plaisir, Don/valeur, Impots, Imprévu, Reste), tu pourras en ajouter ou renommer ensuite.</p>
        <button className="btn" onClick={async () => { try { await ensureDefaultPots(); reload(); } catch (e) { setErr(e.message); } }}>Créer les pots par défaut</button>
      </>
    );
  }
  return (
    <>
      <h1><Picto name="pots" />Pots</h1>
      <Seg value={tab} onChange={setTab} options={TABS} />
      <div style={{ marginTop: 16 }}>
        {tab === 'vue' && <ViewTab d={d} tree={tree} reload={reload} />}
        {tab === 'mois' && <MonthTab d={d} tree={tree} reload={reload} />}
        {tab === 'mouvements' && <MovesTab d={d} tree={tree} reload={reload} />}
      </div>
    </>
  );
}
