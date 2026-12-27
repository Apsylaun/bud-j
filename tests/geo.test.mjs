import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, ZONES, suggestPreset } from '../lib/geo.js';

test('chaque préréglage somme à ~100 % et n’utilise que des zones connues', () => {
  for (const p of PRESETS) {
    const sum = Object.values(p.geo).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 100) < 0.5, `${p.id} = ${sum}`);
    for (const z of Object.keys(p.geo)) assert.ok(ZONES.includes(z), `${p.id} : zone ${z}`);
  }
});
test('suggestion par nom : les cas courants sont reconnus, le plus spécifique gagne', () => {
  assert.equal(suggestPreset({ name: 'Amundi PEA Monde MSCI World UC' }).id, 'world');
  assert.equal(suggestPreset({ name: 'BNPP EASY MSCI WORLD SRI S-SERIES 5 CAPPED' }).id, 'world-sri');
  assert.equal(suggestPreset({ name: 'Amundi EURO STOXX 50 II UCITS' }).id, 'eurostoxx');
  assert.equal(suggestPreset({ name: 'Echiquier World Equity Growth A' }).id, 'echiquier-world');
  assert.equal(suggestPreset({ name: 'Compte', asset_type: 'Fonds euros' }).id, 'euro-fixed');
  assert.equal(suggestPreset({ name: 'Inconnu XYZ' }), null);
});
