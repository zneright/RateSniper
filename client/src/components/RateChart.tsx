import { t } from '../i18n';
import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { formatPct, formatRate } from '../lib/format';
import type { HistoryRange, Pair, PricePoint } from '../lib/types';
import { Spinner } from './ui';

export interface ChartTarget {
  value: number;
  label?: string;
  // the one being edited or looked at; others are drawn quieter
  active?: boolean;
  // a stop-loss floor rather than a target
  floor?: boolean;
}

const PAD = { top: 14, right: 64, bottom: 24, left: 4 };
// past this distance from the price, a target is pinned to the edge instead of
// stretching the scale until the price line is flat
const MAX_TARGET_DISTANCE = 0.06;

function niceStep(span: number, count: number) {
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
}

function timeLabel(t: number, range: HistoryRange) {
  const d = new Date(t * 1000);
  return range === '24h'
    ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function RateChart({
  pair,
  range,
  points,
  current,
  targets = [],
  loading,
  error,
  height = 200,
}: {
  pair: Pair;
  range: HistoryRange;
  points: PricePoint[];
  current?: number;
  targets?: ChartTarget[];
  loading?: boolean;
  error?: string | null;
  height?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();

  // the live rate can be a round newer than the history, so end the line on it
  const series = useMemo(() => {
    if (current === undefined || !points.length) return points;
    const now = Math.floor(Date.now() / 1000);
    return points.at(-1)!.t >= now - 60 ? points : [...points, { t: now, v: current }];
  }, [points, current]);

  const chart = useMemo(() => {
    if (series.length < 2 || width < 80) return null;
    const last = series.at(-1)!.v;
    const innerW = width - PAD.left - PAD.right;
    const innerH = height - PAD.top - PAD.bottom;

    const near = targets.filter((t) => Math.abs(t.value - last) / last <= MAX_TARGET_DISTANCE);
    const values = [...series.map((p) => p.v), ...near.map((t) => t.value)];
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    const minSpan = last * 0.002;
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const pad = (hi - lo) * 0.12;
    lo -= pad;
    hi += pad;

    const t0 = series[0].t;
    const t1 = series.at(-1)!.t;
    const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * innerW;
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;
    const clampY = (v: number) => Math.min(PAD.top + innerH, Math.max(PAD.top, y(v)));

    const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    const area = `${line}L${x(t1).toFixed(1)},${PAD.top + innerH}L${x(t0).toFixed(1)},${PAD.top + innerH}Z`;

    const step = niceStep(hi - lo, 4);
    const yTicks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yTicks.push(v);

    // roughly one label per 120px so they never run into each other
    const nx = Math.max(2, Math.min(5, Math.floor(innerW / 120) + 1));
    const xTicks = Array.from({ length: nx }, (_, i) => t0 + (i / (nx - 1)) * (t1 - t0));

    return { innerW, innerH, x, y, clampY, line, area, yTicks, xTicks, lo, hi, last };
  }, [series, width, height, targets]);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!chart) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < series.length; i++) {
      if (Math.abs(chart.x(series[i].t) - px) < Math.abs(chart.x(series[best].t) - px)) best = i;
    }
    setHover(best);
  };

  const hovered = hover !== null ? series[hover] : null;

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {!chart ? (
        <div className="flex h-full items-center justify-center gap-2 text-[13px] text-muted">
          {loading ? (
            <>
              <Spinner /> Loading history
            </>
          ) : error ? (
            <span className="text-negative">{t(error)}</span>
          ) : (
            'Not enough history yet. Points arrive every 5 minutes.'
          )}
        </div>
      ) : (
        <svg
          width={width}
          height={height}
          className="block touch-none select-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${pair} over the last ${range}`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-fg)" stopOpacity="0.08" />
              <stop offset="100%" stopColor="var(--color-fg)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {chart.yTicks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.left}
                x2={PAD.left + chart.innerW}
                y1={chart.y(v)}
                y2={chart.y(v)}
                stroke="var(--color-line)"
              />
              <text
                x={width - 6}
                y={chart.y(v)}
                dy="0.35em"
                textAnchor="end"
                className="num fill-faint text-[10px]"
              >
                {formatRate(pair, v)}
              </text>
            </g>
          ))}

          {chart.xTicks.map((t, i) => (
            <text
              key={i}
              x={chart.x(t)}
              y={height - 6}
              textAnchor={i === 0 ? 'start' : i === chart.xTicks.length - 1 ? 'end' : 'middle'}
              className="fill-faint text-[10px]"
            >
              {timeLabel(t, range)}
            </text>
          ))}

          <path d={chart.area} fill={`url(#${gradientId})`} />
          <path d={chart.line} fill="none" stroke="var(--color-fg)" strokeWidth="1.5" strokeLinejoin="round" />

          {targets.map((t, i) => {
            const off = t.value > chart.hi ? 'up' : t.value < chart.lo ? 'down' : null;
            const ty = chart.clampY(t.value);
            const gap = ((t.value - chart.last) / chart.last) * 100;
            const color = t.floor ? 'var(--color-negative)' : t.active ? 'var(--color-positive)' : 'var(--color-faint)';
            return (
              <g key={`${t.value}-${i}`} opacity={t.active || t.floor ? 1 : 0.8}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + chart.innerW}
                  y1={ty}
                  y2={ty}
                  stroke={color}
                  strokeDasharray="4 4"
                  strokeOpacity={off ? 0.35 : 1}
                />
                <text
                  x={PAD.left + chart.innerW - 4}
                  y={ty}
                  dy={off === 'down' ? '-0.5em' : t.value >= chart.last ? '-0.5em' : '1.2em'}
                  textAnchor="end"
                  fill={color}
                  className="num text-[10px]"
                >
                  {off === 'up' ? '↑ ' : off === 'down' ? '↓ ' : ''}
                  {t.label ?? 'Target'} {formatRate(pair, t.value)} · {formatPct(gap)}
                </text>
              </g>
            );
          })}

          <circle cx={chart.x(series.at(-1)!.t)} cy={chart.y(chart.last)} r="3" fill="var(--color-fg)" />

          {hovered && (
            <g pointerEvents="none">
              <line
                x1={chart.x(hovered.t)}
                x2={chart.x(hovered.t)}
                y1={PAD.top}
                y2={PAD.top + chart.innerH}
                stroke="var(--color-line-strong)"
              />
              <circle
                cx={chart.x(hovered.t)}
                cy={chart.y(hovered.v)}
                r="3.5"
                fill="var(--color-bg)"
                stroke="var(--color-fg)"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>
      )}

      {chart && hovered && (
        <div className="pointer-events-none absolute top-0 left-1 rounded border border-line-strong bg-raised px-2 py-1 text-[11px]">
          <span className="num font-medium">{formatRate(pair, hovered.v)}</span>
          <span className="ml-2 text-muted">
            {new Date(hovered.t * 1000).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </span>
        </div>
      )}
    </div>
  );
}
