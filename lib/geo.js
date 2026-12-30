// Zones géographiques d'exposition d'un actif et préréglages (A : saisie par actif, B : préréglages par nom de fonds).
// conf : 'source' = chiffres relevés dans une fiche / un document d'indice (voir note) ; 'structure' = déduit de la nature du support
// (ex. indice 100 % France) ; 'estime' = ordre de grandeur NON vérifié, à contrôler d'après la fiche du fonds.
export const ZONES = ['France', 'Europe hors France', 'États-Unis', 'Japon', 'Asie-Pacifique hors Japon', 'Marchés émergents', 'Autres'];

const WORLD = { 'France': 2.3, 'Europe hors France': 12.5, 'États-Unis': 72.8, 'Japon': 5.7, 'Asie-Pacifique hors Japon': 2.9, 'Autres': 3.8 };
const EUROPE_ACTIVE = { 'France': 30, 'Europe hors France': 70 };

// Les plus spécifiques d'abord : la première correspondance gagne.
export const PRESETS = [
  { id: 'world-sri', label: 'Monde SRI (type MSCI World SRI)', re: /world\s*sri|msci\s*world\s*sri/i, geo: WORLD, conf: 'estime',
    note: 'Indice MSCI World SRI non relevé : valeurs de MSCI World reprises par défaut (la part des États-Unis peut différer de quelques points).' },
  { id: 'world', label: 'Monde développé (MSCI World)', re: /msci\s*world|pea\s*monde|\bcw8\b|\bmwrd\b/i, geo: WORLD, conf: 'source',
    note: 'MSCI World au 30/10/2026 (fiche MSCI) : États-Unis 72,8, Japon 5,7, Royaume-Uni 3,5, Canada 3,4, Suisse 2,3. Le découpage Europe hors France / Asie-Pacifique du groupe « autres » est estimé.' },
  { id: 'water', label: 'Eau (MSCI ACWI IMI Water)', re: /pea\s*eau|msci\s*water|\bwater\b/i,
    geo: { 'France': 2.8, 'Europe hors France': 17.3, 'États-Unis': 59.2, 'Japon': 7.6, 'Asie-Pacifique hors Japon': 1.6, 'Marchés émergents': 9.2, 'Autres': 2.3 }, conf: 'source',
    note: 'Indice au 30/06/2026 (fiche Amundi) : États-Unis 59,2, Royaume-Uni 8,1, Japon 7,6, Suisse 3,8, Brésil 3,6, Chine 3,5, France 2,8, Suède 2,7. Rattachement des petites lignes aux zones estimé.' },
  { id: 'em-asia', label: 'Asie émergente (MSCI EM Asia)', re: /asie\s*[ée]mergente|emerging\s*asia|\bem\s*asia\b/i, geo: { 'Marchés émergents': 100 }, conf: 'structure',
    note: 'Indice 100 % marchés émergents d\u2019Asie (Chine, Inde, Taïwan, Corée…) : pas de découpage par pays dans l\u2019app.' },
  { id: 'eurostoxx', label: 'Euro Stoxx 50', re: /euro\s*stoxx\s*50/i, geo: { 'France': 37.9, 'Europe hors France': 62.1 }, conf: 'source',
    note: 'Pondérations par pays au 30/04/2025 (fiche d\u2019indice) : France 37,9, Allemagne 29,3, Pays-Bas 12,5, Espagne 8,6, Italie 8,2, Finlande 1,8, Belgique 1,7.' },
  { id: 'cac40', label: 'CAC 40', re: /cac\s*40|cac40/i, geo: { 'France': 100 }, conf: 'structure',
    note: 'Indice de grandes sociétés françaises (quelques sociétés de droit étranger classées « France » par l\u2019indice).' },
  { id: 'fr-stock', label: 'Action française (siège en France)', re: /air\s*liquide|publicis|thales|airbus|\bpf\s*27\b/i, geo: { 'France': 100 }, conf: 'structure',
    note: 'Classé par siège / cotation, pas par chiffre d\u2019affaires (Publicis réalise environ la moitié de son activité en Amérique du Nord, Air Liquide, Thales et Airbus sont très internationaux). « Air Liquide PF27 » : support non identifié, à vérifier.' },
  { id: 'echiquier-world', label: 'Echiquier World Equity Growth', re: /world\s*equity\s*growth/i,
    geo: { 'Europe hors France': 3, 'États-Unis': 66, 'Japon': 7.5, 'Asie-Pacifique hors Japon': 5, 'Marchés émergents': 18.5 }, conf: 'estime',
    note: 'Portefeuille concentré (≈ 20 lignes) : environ 65 à 70 % États-Unis selon les rapports consultés (Athora, Morningstar 09/2025, LFDE 10/2026), Brésil ≈ 9 %, Japon ≈ 7,6 %. Contrôle la fiche mensuelle.' },
  { id: 'goodvest-planet', label: 'Actions internationales transition écologique', re: /planet\s*ambition/i, geo: WORLD, conf: 'estime',
    note: 'Fonds « Monde » géré par Sycomore : aucune répartition par pays trouvée, valeurs de MSCI World par défaut. À remplacer par la fiche du fonds.' },
  { id: 'europe-index', label: 'Europe (indice type MSCI Europe)', re: /ealow|low\s*carbon.*europe|car\s*100\s*eur|msci\s*europe|stoxx\s*(europe\s*)?600/i, geo: { 'France': 17, 'Europe hors France': 83 }, conf: 'estime',
    note: 'Ordre de grandeur d\u2019un indice actions européennes large : à vérifier sur la fiche du fonds.' },
  { id: 'europe-active', label: 'Actions européennes gérées activement', re: /tocqueville.*europe|dorval.*european|agenor|positive\s*impact\s*europe|croissance\s*durable|euro\s*sustainable\s*growth/i, geo: EUROPE_ACTIVE, conf: 'estime',
    note: 'Fonds actions Europe : le poids de la France dépend du gérant (30 % ici par défaut, non vérifié). À ajuster d\u2019après la fiche du fonds.' },
  { id: 'euro-fixed', label: 'Obligations / monétaire zone euro', re: /obligation|\bbond|green\s*bd|euro\s*gov|mon[ée]taire|temp[ée]r[ée]|choix\s*solidaire|long\s*terme\s*2m|gnrat|g[ée]n[ée]ration|fonds\s*euros?/i, geo: EUROPE_ACTIVE, conf: 'estime',
    note: 'Émetteurs de la zone euro : répartition France / autres pays non relevée (30 / 70 par défaut, non vérifié). Fonds euros : investis surtout en obligations de la zone euro. Fonds mixtes (« Tempéré Solidaire ») : la part actions peut être plus internationale.' },
  { id: 'acwi', label: 'Monde tous pays (type MSCI ACWI)', re: /acwi|all\s*country|tous\s*pays/i,
    geo: { 'France': 2.5, 'Europe hors France': 10, 'États-Unis': 63, 'Japon': 5, 'Asie-Pacifique hors Japon': 3, 'Marchés émergents': 10.5, 'Autres': 6 }, conf: 'estime', note: 'Ordre de grandeur, non vérifié.' },
  { id: 'us', label: 'États-Unis (S&P 500, Nasdaq…)', re: /s&p\s*500|sp500|nasdaq|\bsp\s*500\b|usa|etats-unis|états-unis|u\.s\./i, geo: { 'États-Unis': 100 }, conf: 'structure' },
  { id: 'eu', label: 'Europe (MSCI Europe, Stoxx 600…)', re: /europe|stoxx/i, geo: { 'France': 17, 'Europe hors France': 83 }, conf: 'estime', note: 'Ordre de grandeur, non vérifié.' },
  { id: 'fr', label: 'France', re: /france|français/i, geo: { 'France': 100 }, conf: 'structure' },
  { id: 'em', label: 'Marchés émergents', re: /emerging|émergent|emergent|\bem\b/i, geo: { 'Marchés émergents': 100 }, conf: 'structure' },
  { id: 'jp', label: 'Japon (Topix, Nikkei…)', re: /japan|japon|topix|nikkei/i, geo: { 'Japon': 100 }, conf: 'structure' },
  { id: 'fr-cash', label: '100 % France (livret, fonds euros)', re: /livret|ldds|lep|pel\b/i, geo: { 'France': 100 }, conf: 'structure' },
];

export const CONF_LABEL = { source: 'Chiffres sourcés', structure: 'Déduit de la nature du support', estime: 'Estimation à vérifier' };

// Préréglage suggéré d'après le nom / l'ISIN de l'actif (null si aucune correspondance).
export function suggestPreset(asset) {
  if (asset.asset_type === 'Fonds euros') return PRESETS.find((p) => p.id === 'euro-fixed');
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
