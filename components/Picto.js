// Pictogramme dessiné à la main : masque PNG coloré par la couleur du texte (suit la section et le mode sombre).
const SRC = { dash: '/picto-dash.png', ops: '/picto-ops.png', pots: '/picto-pots.png', pat: '/picto-pat.png', set: '/picto-set.png' };

export default function Picto({ name }) {
  return <span className="picto" style={{ '--ico': `url(${SRC[name]})` }} aria-hidden="true" />;
}
