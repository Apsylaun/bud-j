import { getSupabase } from './supabase.js';
import { fetchAll } from './data.js';

const TABLES = ['accounts', 'account_balances', 'transactions', 'categories', 'category_groups', 'category_pots', 'rules',
  'pots', 'pot_entries', 'pot_months', 'assets', 'asset_values'];

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = () => new Date().toISOString().slice(0, 10);

// Sauvegarde complète (JSON) : toutes les lignes visibles par l'utilisateur connecté. Les tables absentes sont ignorées.
export async function exportAllJson() {
  const out = { app: 'bud-j', exported_at: new Date().toISOString(), tables: {} };
  for (const t of TABLES) {
    try {
      out.tables[t] = await fetchAll((a, b) => getSupabase().from(t).select('*').order('id', { ascending: true, nullsFirst: true }).range(a, b));
    } catch (e) {
      try { out.tables[t] = await fetchAll((a, b) => getSupabase().from(t).select('*').range(a, b)); } catch (e2) { out.skipped = [...(out.skipped || []), t]; }
    }
  }
  download(`bud-j-sauvegarde-${stamp()}.json`, JSON.stringify(out, null, 1), 'application/json');
  return Object.values(out.tables).reduce((s, l) => s + l.length, 0);
}

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; // neutralise les formules (tableur)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Opérations en CSV (séparateur « ; », ouvrable dans Excel / Sheets).
export async function exportTransactionsCsv() {
  const [accs, rows] = await Promise.all([
    fetchAll((a, b) => getSupabase().from('accounts').select('id,name').range(a, b)),
    fetchAll((a, b) => getSupabase().from('transactions').select('date,account_id,label,amount,category,comment').order('date').order('id').range(a, b)),
  ]);
  const name = Object.fromEntries(accs.map((x) => [x.id, x.name]));
  const lines = ['Date;Compte;Libellé;Montant;Catégorie;Commentaire',
    ...rows.map((r) => [r.date, name[r.account_id] || '', r.label, String(r.amount).replace('.', ','), r.category || '', r.comment || ''].map(csvCell).join(';'))];
  download(`bud-j-operations-${stamp()}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8');
  return rows.length;
}

// Patrimoine en CSV (« ; », ouvrable dans Excel / Sheets). rows : lignes affichées (vue filtrée) ou toutes ; lat : dernière valeur par actif.
export function exportAssetsCsv(rows, lat, label = 'patrimoine') {
  const n = (x, d = 2) => (x === null || x === undefined || Number.isNaN(Number(x)) ? '' : String(Math.round(Number(x) * 10 ** d) / 10 ** d).replace('.', ','));
  const head = ['Nom', 'Banque', 'Enveloppe', 'Compte', 'Classe', 'Type', 'ISIN', 'Ticker', 'Quantité', 'PRU', 'Valeur', 'Date de valeur', '% du patrimoine', 'Investi', '+/- value', '+/- value %', 'Variation 1 mois', 'Variation 1 mois %'];
  const lines = [head.join(';'), ...rows.map((r) => {
    const a = r.a, qty = Number(a.quantity) || 0;
    return [a.name, a.bank || '', a.envelope || a.holder || '', a.accountName || '', a.asset_class || '', a.asset_type || '', a.isin || '', a.ticker || '',
      n(qty || null, 4), n(qty > 0 && Number(a.invested) > 0 ? Number(a.invested) / qty : null), n(r.v), lat[a.id] ? lat[a.id].date : '', n(r.pct), n(a.invested),
      n(r.gain ? r.gain.abs : null), n(r.gain ? r.gain.pct : null), n(r.var1 ? r.var1.abs : null), n(r.var1 ? r.var1.pct : null)].map(csvCell).join(';');
  })];
  download(`bud-j-${label}-${stamp()}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8');
  return rows.length;
}
