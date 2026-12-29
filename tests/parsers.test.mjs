import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImport, stripCard } from '../lib/parsers.js';

test('stripCard retire le préfixe et le suffixe « carte »', () => {
  assert.equal(stripCard('CARTE 12/11 AMAZON PARIS'), 'AMAZON PARIS');
  assert.equal(stripCard('Paiement par carte X9999 FNAC'), 'FNAC');
  assert.equal(stripCard('1 SIAM THAI PARIS 31/10 CARTE X862'), '1 SIAM THAI PARIS 31/10');
  assert.equal(stripCard('CARTE'), 'CARTE'); // jamais de libellé vide
  assert.equal(stripCard('VIR SEPA JEAN'), 'VIR SEPA JEAN');
});

const CM = [
  'Compte : CC 15489 04706 00042918601',
  'R.I.B. : 15489 04706 00042918601',
  'Solde initial : ;;;EUR',
  'Date;Valeur;Libellé;Débit;Crédit;Solde;Dev',
  '11/1/26;11/1/26;VIR INST COMPTE FORTUNEO;-1000;;;EUR',
  '11/13/26;11/13/26;SALAIRE ACME;;2500,50;;EUR',
  ';;;Solde au 07/12/2026 : ;;4500,14;EUR',
].join('\n');

test('Crédit Mutuel : dates m/j/aa détectées, montants signés, solde et numéro de compte lus', () => {
  const r = parseImport(CM);
  assert.equal(r.format, 'Crédit Mutuel');
  assert.deepEqual(r.rows.map((x) => [x.date, x.amount]), [['2026-11-01', -1000], ['2026-11-13', 2500.5]]);
  assert.equal(r.meta.balance, 4500.14);
  assert.equal(r.meta.accountRef, '00042918601');
});

test('les empreintes ne changent pas quand le préfixe « carte » est retiré du libellé affiché', () => {
  const r = parseImport(['Date;Valeur;Libellé;Débit;Crédit;Solde;Dev', '03/11/2026;03/11/2026;CARTE 12/11 AMAZON;-12,5;;;EUR'].join('\n'));
  assert.equal(r.rows[0].label, 'AMAZON');
  assert.match(r.rows[0].hash, /CARTE 12\/11 AMAZON/);
});
