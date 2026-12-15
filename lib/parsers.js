// Formats gérés : Fortuneo (montants signés) et Crédit Agricole (débits non signés, en-tête de relevé).
// Ajouter une banque = détecter son en-tête dans parseBankCsv.

export function decodeBuffer(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

export function parseCsv(text, delim = ';') {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = ''; rows.push(row); row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const nh = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const num = (s) => {
  const t = (s ?? '').toString().replace(/[\s\u00a0€]/g, '').replace(',', '.');
  if (t === '') return 0;
  const v = Number(t);
  return Number.isFinite(v) ? v : NaN;
};
// Dates « JJ/MM/AAAA », mais aussi « J/M/AA » ; order = 'dmy' (défaut) ou 'mdy' (export tableur en format américain).
const dateIso = (s, order = 'dmy') => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec((s || '').trim());
  if (!m) return null;
  const [d, mo] = order === 'mdy' ? [m[2], m[1]] : [m[1], m[2]];
  if (Number(d) < 1 || Number(d) > 31 || Number(mo) < 1 || Number(mo) > 12) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
};
// Devine l'ordre jour/mois : si un 2ᵉ nombre dépasse 12, c'est « mois/jour/année » ; sinon « jour/mois/année ».
function dateOrder(cells) {
  let mdy = false, dmy = false;
  for (const c of cells) {
    const m = /^(\d{1,2})\/(\d{1,2})\//.exec((c || '').trim());
    if (!m) continue;
    if (Number(m[2]) > 12) mdy = true;
    if (Number(m[1]) > 12) dmy = true;
  }
  return mdy && !dmy ? 'mdy' : 'dmy';
}
const cleanLabel = (s) => (s || '').replace(/\s+/g, ' ').replace(/[\s-]+$/, '').trim();

// Retire le préfixe « CARTE [X1234] [JJ/MM] » (ou « PAIEMENT PAR CARTE … ») d'un libellé ; inchangé si rien ne reste.
export function stripCard(label) {
  const s = String(label || '');
  const out = s.replace(/^\s*(?:paiement\s+(?:par\s+)?)?carte\s+(?:[x*]+\d{2,4}\s+)?(?:\d{2}\/\d{2}(?:\/\d{2,4})?\s+)?/i, '').trim();
  // Crédit Mutuel : la mention « CARTE X862 » est en fin de libellé.
  const tail = out.replace(/\s+carte\s+x?\d{3,4}$/i, '').trim();
  return tail || out || s;
}

// Empreinte : date|libellé|montant + rang d'occurrence (2 achats identiques le même jour restent distincts).
// Calculée sur le libellé d'origine : retirer « carte » ne change donc pas les empreintes déjà en base.
function addHashes(rows) {
  const seen = new Map();
  for (const t of rows) {
    const k = `${t.date}|${t.label}|${t.amount.toFixed(2)}`;
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    t.hash = `${k}#${n}`;
    t.raw = t.label;
    t.label = stripCard(t.label);
  }
}

export function parseBankCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const hl = clean.split(/\r?\n/).find((l) => { const n = nh(l); return n.startsWith('date') && n.includes('libelle'); }) || '';
  const delim = (hl.match(/;/g) || []).length >= (hl.match(/,/g) || []).length ? ';' : ',';
  const rows = parseCsv(clean, delim);
  const h = rows.findIndex((r) => r.length >= 4 && nh(r[0]).startsWith('date') && nh(r.join(';')).includes('libelle'));
  if (h < 0) throw new Error('Format non reconnu (Fortuneo, Crédit Agricole, Crédit Mutuel ou modèle GSheet).');

  const head = rows[h].map(nh);
  const find = (re) => head.findIndex((x) => re.test(x));
  const iDate = Math.max(find(/^date (d')?op/), 0);
  const iLabel = find(/^libelle/), iDeb = find(/^debit/), iCred = find(/^credit/);
  if (iLabel < 0 || iDeb < 0 || iCred < 0) throw new Error('Colonnes Libellé / Débit / Crédit introuvables.');
  const format = head.some((x) => x.startsWith('date valeur')) ? 'Fortuneo' : head.includes('valeur') ? 'Crédit Mutuel' : 'Crédit Agricole';

  // Métadonnées du relevé (CA) : solde et compte
  const meta = { balance: null, balanceDate: null, accountLine: null, accountRef: null };
  for (const r of rows.slice(0, h)) {
    const line = r.join(' ').trim();
    const b = /solde au (\d{2}\/\d{2}\/\d{4})\s*:?\s*(-?[\d\s.,]+?)\s*€/i.exec(line);
    if (b) { meta.balanceDate = dateIso(b[1]); meta.balance = num(b[2]); }
    if (/^compte/i.test(line)) {
      meta.accountLine = line;
      const n = /(\d{8,})/.exec(line);
      if (n && !meta.accountRef) meta.accountRef = n[1];
    }
    // Crédit Mutuel : « R.I.B. : 15489 04706 00042918601 » → numéro de compte (dernier groupe).
    const rib = /r\.?i\.?b\.?\s*:\s*([\d ]+)/i.exec(line);
    if (rib) { const g = rib[1].trim().split(/\s+/); meta.accountRef = g[g.length - 1]; }
  }

  // Solde de fin de relevé (Crédit Mutuel : « Solde au JJ/MM/AAAA : » suivi du montant, sous le tableau).
  if (meta.balance === null) {
    for (const r of rows.slice(h + 1)) {
      const b = /solde au (\d{2}\/\d{2}\/\d{4})/i.exec(r.join(' '));
      const cell = b && r.find((c, i) => i > 0 && /^-?[\d\s.]*\d,\d{2}$|^-?\d+(\.\d+)?$/.test((c || '').trim()));
      if (cell) { meta.balanceDate = dateIso(b[1]); meta.balance = num(cell); }
    }
  }

  const order = dateOrder(rows.slice(h + 1).map((r) => r[iDate]));
  const out = [], errors = [];
  for (const r of rows.slice(h + 1)) {
    const date = dateIso(r[iDate], order);
    if (!date) continue; // lignes vides / pied de page
    const deb = num(r[iDeb]), cred = num(r[iCred]);
    if (Number.isNaN(deb) || Number.isNaN(cred)) { errors.push(r.join(';')); continue; }
    const amount = Math.round((cred - Math.abs(deb)) * 100) / 100;
    if (amount === 0) continue;
    out.push({ date, label: cleanLabel(r[iLabel]), amount });
  }

  addHashes(out);
  return { format, rows: out, meta, errors };
}

// Modèle GSheet : Année, Mois, Date, Date Valeur, Libellé, Montant (dépense), Crédit, Motif (catégorie), Note (commentaire).
export function parseGSheet(text, delim = ',') {
  const rows = parseCsv(text, delim);
  const h = rows.findIndex((r) => r.some((c) => nh(c) === 'libelle') && r.some((c) => nh(c) === 'motif'));
  if (h < 0) throw new Error('Modèle GSheet non reconnu (colonnes Date, Libellé, Montant, Motif attendues).');
  const head = rows[h].map(nh);
  const find = (re) => head.findIndex((x) => re.test(x));
  const iDate = head.indexOf('date'), iLabel = find(/^libelle/), iAmt = find(/^montant/);
  const iCred = find(/^credit/), iMotif = find(/^motif/), iNote = find(/^note/);
  if (iDate < 0 || iLabel < 0 || iAmt < 0) throw new Error('Colonnes Date, Libellé et Montant introuvables.');

  const out = [], errors = [];
  for (const r of rows.slice(h + 1)) {
    const date = dateIso(r[iDate]);
    if (!date) continue;
    const deb = num(r[iAmt]), cred = iCred >= 0 ? num(r[iCred]) : 0;
    if (Number.isNaN(deb) || Number.isNaN(cred)) { errors.push(r.join(delim)); continue; }
    const amount = Math.round((cred - Math.abs(deb)) * 100) / 100;
    if (amount === 0) continue;
    out.push({
      date, label: cleanLabel(r[iLabel]), amount,
      category: ((r[iMotif] || '').trim()) || null,
      comment: iNote >= 0 ? ((r[iNote] || '').trim() || null) : null,
    });
  }
  addHashes(out);
  return { format: 'GSheet', rows: out, meta: { balance: null, balanceDate: null, accountLine: null, accountRef: null }, errors };
}

// Point d'entrée : détecte le modèle GSheet (colonne Motif) sinon un export bancaire.
export function parseImport(text) {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  if (nh(first).includes('motif') && nh(first).includes('libelle')) {
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    return parseGSheet(t, delim);
  }
  return parseBankCsv(t);
}
