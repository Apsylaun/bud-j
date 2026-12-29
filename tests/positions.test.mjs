import test from 'node:test';
import assert from 'node:assert/strict';
import { readPositionsFile } from '../lib/positions.js';

const file = (name, text) => { const b = Buffer.from(text, 'utf8'); return { name, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
test('positions : export séparé par des virgules (Bourse Direct), décimales entre guillemets', async () => {
  const csv = 'Nom,ISIN,Cours,Quantité,PRU (EUR)\n"L\\\'Air Liquide",FR0000120073,"182,18",10,"179,858"\n';
  const p = await readPositionsFile(file('p.csv', csv));
  assert.equal(p.length, 1);
  assert.deepEqual([p[0].name, p[0].isin, p[0].quantity, p[0].value], ["L'Air Liquide", 'FR0000120073', 10, 1821.8]);
});
test('positions : export séparé par des points-virgules', async () => {
  const p = await readPositionsFile(file('p.csv', 'Nom;ISIN;Cours;Quantité;PRU\nETF;LU1;100,5;2;90\n'));
  assert.equal(p[0].value, 201);
});
