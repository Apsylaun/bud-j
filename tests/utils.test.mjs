import test from 'node:test';
import assert from 'node:assert/strict';
import { r2, parseDecimal, normHeader } from '../lib/utils.js';

test('r2 arrondit à 2 décimales', () => { assert.equal(r2(1.005), 1.01); assert.equal(r2(-2.499), -2.5); });
test('parseDecimal accepte virgule et point, 0 si invalide', () => {
  assert.equal(parseDecimal('12,5'), 12.5); assert.equal(parseDecimal('3.2'), 3.2); assert.equal(parseDecimal('abc'), 0); assert.equal(parseDecimal(''), 0);
});
test('normHeader retire accents, casse et espaces multiples', () => assert.equal(normHeader('  Quantité   Détenue '), 'quantite detenue'));
