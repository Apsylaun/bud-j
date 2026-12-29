import { fmtPct } from '../lib/wealth.js';
import { eur } from '../lib/format.js';

// Variation en pastille : ▲ vert / ▼ rouge.
//  - <VarTag pct={3.2} />                : pourcentage direct ;
//  - <VarTag diff={120} base={4000} />   : écart (affiché en % de la base, ou en € si la base est nulle).
export default function VarTag({ pct, diff, base }) {
  const hasDiff = diff !== undefined && diff !== null;
  const p = pct !== undefined ? pct : hasDiff && base ? (diff / base) * 100 : null;
  if (pct !== undefined && (pct === null || !Number.isFinite(pct))) return null;
  if (pct === undefined && !hasDiff) return null;
  const neg = hasDiff ? diff < 0 : pct < 0;
  const text = p !== null ? fmtPct(Math.abs(p)).replace('+', '') : eur(Math.abs(diff));
  return <span className={'vtag' + (neg ? ' neg' : '')}>{neg ? '▼' : '▲'} {text}</span>;
}
