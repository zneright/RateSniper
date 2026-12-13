import { t } from '../i18n';
import type { PricePoint } from '../lib/types';

// Flat version of the hero chart, for browsers without WebGL and while the 3D one loads.
export function StaticRibbon({ points, target }: { points: PricePoint[]; target?: number }) {
  const W = 600;
  const H = 420;
  const pad = 36;
  const values = points.map((p) => p.v);
  if (values.length < 2) {
    return <div className="h-full w-full animate-pulse bg-raised/60" />;
  }
  const lo = Math.min(...values, target ?? Infinity);
  const hi = Math.max(...values, target ?? -Infinity);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - lo) / span) * (H - pad * 2.6);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(values.length - 1)},${H - pad} L${x(0)},${H - pad} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="img" aria-label={t('The rate over the last 24 hours')}>
      <defs>
        <linearGradient id="ribbon-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2754ba" stopOpacity="0.22" />
          <stop offset="1" stopColor="#2754ba" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={pad} x2={W - pad} y1={pad + f * (H - pad * 2)} y2={pad + f * (H - pad * 2)} stroke="#b1d4e5" strokeOpacity="0.5" />
      ))}
      <path d={area} fill="url(#ribbon-fill)" />
      <path d={line} fill="none" stroke="#2754ba" strokeWidth="2.5" strokeLinejoin="round" />
      {target && (
        <line x1={pad} x2={W - pad} y1={y(target)} y2={y(target)} stroke="#00aee6" strokeWidth="1.5" strokeDasharray="6 6" />
      )}
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r="5" fill="#00aee6" />
    </svg>
  );
}
