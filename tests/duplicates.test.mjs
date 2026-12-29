import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates } from '../lib/duplicates.js';

const tx = (id, date, label, extra = {}) => ({ id, account_id: 'a', date, amount: -12.5, label, ...extra });
test('doublon potentiel : même compte, même montant, ≤ 2 jours, libellés proches', () => {
  const d = findDuplicates([tx(1, '2026-11-03', 'AMAZON PARIS'), tx(2, '2026-11-04', 'Amazon Paris FR'), tx(3, '2026-11-04', 'Boulangerie'), tx(4, '2026-11-20', 'AMAZON PARIS')]);
  assert.deepEqual([...d.keys()].sort(), [1, 2]);
});
test('une opération confirmée (dup_ok) n’est plus signalée', () => {
  assert.equal(findDuplicates([tx(1, '2026-11-03', 'AMAZON', { dup_ok: true }), tx(2, '2026-11-03', 'AMAZON', { dup_ok: true })]).size, 0);
});
