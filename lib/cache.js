// Cache mémoire (durée de vie : la session). Sert à afficher tout de suite les données déjà chargées
// pendant que la page se rafraîchit en arrière-plan (stale-while-revalidate).
const store = new Map();
export const cacheGet = (key) => store.get(key);
export const cacheSet = (key, value) => { store.set(key, value); };
export const cacheClear = () => store.clear();
