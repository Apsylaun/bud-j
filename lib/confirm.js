// Confirmation sous forme de fenêtre (remplace window.confirm). confirmAsk({ title, message, confirmLabel, requireText }) → Promise<boolean>.
// requireText : l'utilisateur doit retaper ce texte (suppressions non annulables).
let host = null;
export function registerConfirmHost(fn) {
  host = fn;
  return () => { if (host === fn) host = null; };
}
export function confirmAsk(opts) {
  if (!host) return Promise.resolve(typeof window !== 'undefined' ? window.confirm(opts.message || opts.title || 'Confirmer ?') : false);
  return new Promise((resolve) => host({ ...opts, resolve }));
}
