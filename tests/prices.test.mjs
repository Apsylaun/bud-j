import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchQuote, resolveTicker, refreshPrices } from '../lib/prices.js';

const fakeFetch = async (url) => {
  if (url.includes('/search')) return { ok: true, json: async () => ({ quotes: [{ symbol: 'CW8.MI', quoteType: 'ETF' }, { symbol: 'CW8.PA', quoteType: 'ETF' }] }) };
  return { ok: true, json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: 512.34, regularMarketTime: 1765810000, currency: 'EUR' } }] } }) };
};
test('ISIN → ticker : la cotation Paris est préférée', async () => assert.equal(await resolveTicker('LU1681043599', fakeFetch), 'CW8.PA'));
test('dernier cours', async () => assert.deepEqual(await fetchQuote('CW8.PA', fakeFetch), { price: 512.34, date: '2025-12-15', currency: 'EUR' }));
test('refreshPrices : valeur = quantité × cours, enregistrée en source « api »', async () => {
  const rows = [];
  const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) }), insert: async (r) => { rows.push(r); return { error: null }; }, update: () => ({ eq: async () => ({ error: null }) }) }) };
  const out = await refreshPrices(db, [{ id: 'a1', owner_id: 'u1', name: 'ETF', isin: 'LU1681043599', ticker: null, quantity: 3 }], fakeFetch);
  assert.equal(out.updated, 1);
  assert.deepEqual([rows[0].value, rows[0].source], [1537.02, 'api']);
});
