// Tirelire dessinée à la main : le niveau de remplissage (0 à 1) monte dans le corps.
// size : largeur en px ou valeur CSS (la hauteur suit le ratio du dessin).
export default function PigBank({ fill = 0, color = '#F4A0C4', negative = false, label = 'Pot', size = 120 }) {
  const f = Math.max(0, Math.min(1, fill));
  return (
    <span className={'pigpic' + (negative ? ' neg' : '')} role="img" aria-label={label} style={{ '--f': f, '--c': color, width: size }}>
      <span className="pigfill" />
      <span className="pigline" />
    </span>
  );
}
