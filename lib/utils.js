// Petits utilitaires partagés (une seule définition pour toute l'appli).

// Arrondi à 2 décimales (montants en euros).
export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Nombre saisi dans un champ (virgule ou point) ; 0 si vide ou invalide.
export const parseDecimal = (s) => Number(String(s).replace(',', '.')) || 0;

// Date du jour au format AAAA-MM-JJ (UTC).
export const isoToday = () => new Date().toISOString().slice(0, 10);

// Texte normalisé pour comparer des en-têtes : sans accents, minuscules, espaces simples.
export const normHeader = (s) => (s == null ? '' : String(s)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
