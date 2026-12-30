'use client';
import { useEffect, useMemo, useState } from 'react';
import { getSupabase } from '../lib/supabase.js';
import { loadRules, loadCategories, fetchAll } from '../lib/data.js';
import { decodeBuffer, parseImport } from '../lib/parsers.js';
import { makeCategorizer, norm } from '../lib/rules.js';
import { categoryList, paletteColor } from '../lib/categories.js';
import { pushUndo } from '../lib/undo.js';
import { friendly } from '../lib/errors.js';
import { eur, dateFr } from '../lib/format.js';
import { Tag } from './Tag.js';
import Modal from './Modal.js';

// Import d'un CSV bancaire (Fortuneo, Crédit Agricole) ou du modèle GSheet (catégorie = colonne Motif, commentaire = colonne Note).
export default function ImportPanel({ accounts, initialFile, onDone, onClose }) {
  const [accountId, setAccountId] = useState(accounts[0] ? accounts[0].id : '');
  const [rules, setRules] = useState([]);
  const [parsed, setParsed] = useState(null);
  const [known, setKnown] = useState(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [force, setForce] = useState(false);

  useEffect(() => { loadRules().then(setRules).catch(() => {}); }, []);

  async function loadFile(f) {
    setError(''); setParsed(null); setKnown(null); setFileName(f.name);
    try { setParsed(parseImport(decodeBuffer(await f.arrayBuffer()))); }
    catch (err) { setError(err.message); }
  }
  const onFile = (e) => { const f = e.target.files && e.target.files[0]; if (f) loadFile(f); };
  // Fichier déposé sur la page : chargé dès l'ouverture de la fenêtre.
  useEffect(() => { if (initialFile) loadFile(initialFile); }, [initialFile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Compte : le numéro lu dans le fichier présélectionne le compte déjà associé ; une incohérence est signalée.
  const ref = parsed && parsed.meta ? parsed.meta.accountRef : null;
  useEffect(() => {
    setForce(false);
    if (!ref) return;
    const m = accounts.find((a) => a.import_ref === ref);
    if (m) setAccountId(m.id);
  }, [ref, accounts]);
  const chosen = accounts.find((a) => a.id === accountId);
  const mismatch = !!(ref && chosen && chosen.import_ref && chosen.import_ref !== ref);
  const refOwner = ref ? accounts.find((a) => a.import_ref === ref) : null;

  // Doublons : empreintes déjà présentes sur ce compte, sur la plage de dates du fichier.
  useEffect(() => {
    if (!parsed || !accountId || !parsed.rows.length) { setKnown(null); return; }
    let off = false;
    const dates = parsed.rows.map((r) => r.date).sort();
    fetchAll((a, b) => getSupabase().from('transactions').select('hash').eq('account_id', accountId)
      .gte('date', dates[0]).lte('date', dates[dates.length - 1]).order('id').range(a, b))
      .then((r) => { if (!off) setKnown(new Set(r.map((x) => x.hash))); })
      .catch((e) => { if (!off) setError(friendly(e)); });
    return () => { off = true; };
  }, [parsed, accountId]);

  const [showAll, setShowAll] = useState(false);
  const categorize = useMemo(() => makeCategorizer(rules), [rules]);
  const byNorm = useMemo(() => Object.fromEntries(categoryList().map((c) => [norm(c.name), c.name])), []);
  const fresh = useMemo(() => (parsed && known
    ? parsed.rows.filter((r) => !known.has(r.hash)).map((r) => {
      const given = r.category ? (byNorm[norm(r.category)] || r.category) : null;
      return { ...r, category: given || categorize(r.raw || r.label), source: given ? 'manual' : 'rule' };
    })
    : []), [parsed, known, categorize, byNorm]);
  const existing = new Set(categoryList().map((c) => c.name));
  const newCats = [...new Set(fresh.map((r) => r.category).filter((c) => c && !existing.has(c)))];

  async function doImport() {
    setBusy(true); setError('');
    try {
      const sb = getSupabase();
      if (newCats.length) {
        const base = categoryList().length;
        const max = categoryList().reduce((m, c) => Math.max(m, c.sort || 0), 0);
        const r = await sb.from('categories').insert(newCats.map((name, i) => ({ name, kind: 'expense', color: paletteColor(base + i), sort: max + 1 + i })));
        if (r.error) throw r.error;
        await loadCategories();
      }
      const payload = fresh.map((r) => ({
        account_id: accountId, date: r.date, label: r.label, amount: r.amount, hash: r.hash,
        category: r.category, cat_source: r.category ? r.source : null, comment: r.comment || null,
      }));
      const ids = [];
      for (let i = 0; i < payload.length; i += 500) {
        const { data, error: err } = await sb.from('transactions')
          .upsert(payload.slice(i, i + 500), { onConflict: 'account_id,hash', ignoreDuplicates: true }).select('id');
        if (err) throw err;
        ids.push(...data.map((x) => x.id));
      }
      const { balance, balanceDate } = parsed.meta;
      if (balance != null && balanceDate) {
        await sb.from('account_balances').upsert({ account_id: accountId, date: balanceDate, balance }, { onConflict: 'account_id,date' });
      }
      // Première importation d'un fichier avec numéro de compte : on mémorise le lien compte ↔ numéro.
      if (ref && chosen && !chosen.import_ref) await sb.from('accounts').update({ import_ref: ref }).eq('id', accountId);
      pushUndo(`Import de ${ids.length} opération(s)`, async () => {
        for (let i = 0; i < ids.length; i += 100) {
          const { error: e2 } = await getSupabase().from('transactions').delete().in('id', ids.slice(i, i + 100));
          if (e2) throw e2;
        }
      });
      const todo = payload.filter((p) => !p.category).length;
      onDone(`${ids.length} opération(s) importée(s)${newCats.length ? `, ${newCats.length} catégorie(s) créée(s)` : ''}${todo ? `, ${todo} à catégoriser` : ''}.`);
    } catch (e) { setError(friendly(e)); setBusy(false); }
  }

  const nTodo = fresh.filter((r) => !r.category).length;
  const nGiven = fresh.filter((r) => r.source === 'manual' && r.category).length;
  const nRule = fresh.length - nTodo - nGiven;
  // À catégoriser en premier : c'est ce qu'il reste à traiter après l'import.
  const preview = [...fresh].sort((a, b) => Number(!!a.category) - Number(!!b.category));
  const dates = parsed ? parsed.rows.map((r) => r.date).sort() : [];
  const inSum = fresh.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);
  const outSum = fresh.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0);

  return (
    <Modal title="Importer des opérations" onClose={onClose}>
      <div className="formgrid">
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Compte">
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} — {a.bank}{a.shared ? ' (commun)' : ''}</option>)}
        </select>
        <label className={'dropzone' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); }}>
          <b>{fileName || 'Glisse un fichier CSV ici'}</b>
          <span>ou clique pour parcourir</span>
          <input type="file" accept=".csv,text/csv" onChange={onFile} disabled={!accountId} />
        </label>
        <p className="hint" style={{ margin: 0 }}>Fortuneo, Crédit Agricole, Crédit Mutuel ou modèle GSheet (colonnes Date, Libellé, Montant, Crédit, Motif, Note). Les opérations déjà importées sont ignorées.</p>
        {error && <p className="err">{error}</p>}
        {parsed && (
          <>
            <p className="muted" style={{ margin: 0 }}>
              <b>{fileName}</b> : format {parsed.format}, {parsed.rows.length} lignes du {dates.length ? dateFr(dates[0]) : '–'} au {dates.length ? dateFr(dates[dates.length - 1]) : '–'}.
              {known && <> {fresh.length} nouvelle{fresh.length > 1 ? 's' : ''}, {parsed.rows.length - fresh.length} déjà présente{parsed.rows.length - fresh.length > 1 ? 's' : ''}.</>}
              {parsed.meta.balance != null && <> Solde indiqué par la banque : {eur(parsed.meta.balance, 2)} au {dateFr(parsed.meta.balanceDate)}.</>}
            </p>
            {parsed.errors.length > 0 && <p className="err">{parsed.errors.length} ligne(s) illisible(s) ignorée(s).</p>}
            {newCats.length > 0 && <p className="hint" style={{ margin: 0 }}>Catégories à créer : {newCats.join(', ')}.</p>}
            {fresh.length > 0 && (
              <>
                <p style={{ margin: 0 }}>Entrées {eur(inSum, 2)} · Sorties {eur(outSum, 2)}</p>
                <p style={{ margin: 0 }}>
                  <b>{nRule + nGiven}</b> catégorisée{nRule + nGiven > 1 ? 's' : ''} automatiquement{nGiven > 0 ? ` (dont ${nGiven} d’après le fichier)` : ''} · <b className={nTodo ? 'neg' : ''}>{nTodo}</b> à catégoriser après l’import.
                </p>
                <div className="scroll-x" style={showAll ? { maxHeight: 320, overflowY: 'auto' } : undefined}>
                  <table className="prev"><tbody>
                    {preview.slice(0, showAll ? preview.length : 10).map((r) => (
                      <tr key={r.hash}>
                        <td>{dateFr(r.date)}</td>
                        <td>{r.label}<br />{r.category ? <Tag name={r.category} /> : <span className="muted">À catégoriser</span>}{r.comment ? <span className="muted"> · note</span> : null}</td>
                        <td>{eur(r.amount, 2)}</td>
                      </tr>
                    ))}
                  </tbody></table>
                </div>
                {fresh.length > 10 && <button type="button" className="btn ghost sm" onClick={() => setShowAll(!showAll)}>{showAll ? 'Réduire' : `Voir les ${fresh.length} opérations`}</button>}
              </>
            )}
          </>
        )}
        {mismatch && (
          <div className="warn">
            Ce fichier porte le numéro de compte {ref}, déjà associé à {refOwner ? `« ${refOwner.name} »` : 'un autre compte'}, pas à « {chosen.name} ».
            <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Importer quand même dans « {chosen.name} »</label>
          </div>
        )}
        <div className="form">
          <button className="btn" onClick={doImport} disabled={busy || fresh.length === 0 || (mismatch && !force)}>
            {busy ? 'Import…' : `Importer ${fresh.length} opération${fresh.length > 1 ? 's' : ''}`}
          </button>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </Modal>
  );
}
