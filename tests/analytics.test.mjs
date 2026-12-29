import test from 'node:test';
import assert from 'node:assert/strict';
import { sankey, summarize } from '../lib/analytics.js';

const rows = [
  { kind: 'income', category: 'Salaire', value: 2000, month: '2026-11' },
  { kind: 'expense', category: 'Autre', value: 100, month: '2026-11' },
  { kind: 'expense', category: 'Transport', value: 50, month: '2026-11' },
  { kind: 'expense', category: 'Médical', value: -30, month: '2026-11' }, // remboursement > dépenses
];
const groupOf = (n) => ({ Autre: 'Autre', Transport: 'Autre' }[n] || null);

function hasCycle(g) {
  const adj = {}; g.links.forEach((l) => { (adj[l.source] = adj[l.source] || []).push(l.target); });
  const seen = {}, stack = {}; let cyc = false;
  const dfs = (u) => { seen[u] = 1; stack[u] = 1; for (const v of adj[u] || []) { if (stack[v]) cyc = true; else if (!seen[v]) dfs(v); } stack[u] = 0; };
  g.nodes.forEach((_, i) => { if (!seen[i]) dfs(i); });
  return cyc;
}

test('sankey : groupe et catégorie de même nom → deux nœuds, aucun cycle', () => {
  const g = sankey(rows, [{ name: 'Voyage', value: 500 }], groupOf);
  assert.equal(hasCycle(g), false);
  assert.equal(g.nodes.filter((n) => n.name === 'Autre').length, 2);
});
test('sankey : une catégorie de dépense au solde négatif devient une source de revenus', () => {
  const g = sankey(rows, null, groupOf);
  const med = g.nodes.findIndex((n) => n.name === 'Médical');
  assert.ok(g.links.some((l) => l.source === med && l.value === 30));
});
test('summarize : la part payée par un pot sort de l’excédent (dépense et remboursement)', () => {
  const accounts = { a: { id: 'a', shared: false } };
  const txs = [{ id: 1, account_id: 'a', date: '2026-11-01', amount: -40, category: 'Médical' }, { id: 2, account_id: 'a', date: '2026-11-02', amount: 15, category: 'Médical' }];
  assert.deepEqual(summarize(txs, accounts, 'perso', null, { 1: 40, 2: -15 }).map((r) => r.value), [0, 0]);
  assert.deepEqual(summarize(txs, accounts, 'perso', null, null).map((r) => r.value), [40, -15]);
});
