// Zones géographiques d'exposition d'un actif et préréglages (A : saisie par actif, B : préréglages par type de fonds).
// Les préréglages sont APPROXIMATIFS (ordres de grandeur d'indices courants) : à vérifier / ajuster d'après la fiche du fonds.
export const ZONES = ['France', 'Europe hors France', 'États-Unis', 'Japon', 'Asie-Pacifique hors Japon', 'Marchés émergents', 'Autres'];

export const PRESETS = [
  { id: 'world', label: 'Monde développé (type MSCI World)', re: /msci\s*world|world\b|monde\b|\bcw8\b|\bmwrd\b/i,
    geo: { 'France': 3, 'Europe hors France': 12, 'États-Unis': 71, 'Japon': 6, 'Asie-Pacifique hors Japon': 3.5, 'Autres': 4.5 } },
  { id: 'acwi', label: 'Monde tous pays (type MSCI ACWI)', re: /acwi|all\s*country|tous\s*pays/i,
    geo: { 'France': 2.5, 'Europe hors France': 10, 'États-Unis': 63, 'Japon': 5, 'Asie-Pacifique hors Japon': 3, 'Marchés émergents': 10.5, 'Autres': 6 } },
  { id: 'us', label: 'États-Unis (S&P 500, Nasdaq…)', re: /s&p\s*500|sp500|nasdaq|\bsp\s*500\b|usa|etats-unis|états-unis|u\.s\./i, geo: { 'États-Unis': 100 } },
  { id: 'eu', label: 'Europe (MSCI Europe, Stoxx 600…)', re: /europe|stoxx|euro\s*stoxx/i, geo: { 'France': 17, 'Europe hors France': 83 } },
  { id: 'fr', label: 'France (CAC 40…)', re: /cac\s*40|cac40|france|français/i, geo: { 'France': 100 } },
  { id: 'em', label: 'Marchés émergents', re: /emerging|émergent|emergent|\bem\b/i, geo: { 'Marchés émergents': 100 } },
  { id: 'jp', label: 'Japon (Topix, Nikkei…)', re: /japan|japon|topix|nikkei/i, geo: { 'Japon': 100 } },
  { id: 'fr-cash', label: '100 % France (livret, fonds euros)', re: /livret|fonds\s*euro|ldds|lep|pel\b/i, geo: { 'France': 100 } },
];

// Préréglage suggéré d'après le nom / l'ISIN de l'actif (null si aucune correspondance).
export function suggestPreset(asset) {
  const s = `${asset.name || ''} ${asset.isin || ''} ${asset.ticker || ''}`;
  return PRESETS.find((p) => p.re.test(s)) || null;
}

// Normalise une répartition { zone: % } (valeurs numériques ≥ 0) ; retourne null si vide.
export function cleanGeo(geo) {
  if (!geo || typeof geo !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(geo)) { const n = Number(v); if (n > 0) out[k] = n; }
  return Object.keys(out).length ? out : null;
}
