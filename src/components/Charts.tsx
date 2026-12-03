import type { Kline } from '../lib/types';
import { formatUsd } from '../lib/utils';

export function LineChart({ klines, compare }: { klines: Kline[]; compare?: Kline[] }) {
  if (klines.length < 2) return <div className="glass-soft p-4 text-sm muted">Data chart belum cukup.</div>;
  const width = 720; const height = 260; const pad = 24;
  const all = [...klines.map((k) => k.close), ...(compare?.map((k) => k.close) ?? [])];
  const min = Math.min(...all); const max = Math.max(...all); const range = max - min || 1;
  const points = (series: Kline[]) => series.map((k, index) => `${pad + (index / Math.max(1, series.length - 1)) * (width - pad * 2)},${height - pad - ((k.close - min) / range) * (height - pad * 2)}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Line chart">
        {[0.25, 0.5, 0.75].map((ratio) => <line key={ratio} x1={pad} x2={width - pad} y1={height * ratio} y2={height * ratio} stroke="var(--border)" />)}
        <polyline fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={points(klines)} />
        {compare && compare.length > 1 && <polyline fill="none" stroke="var(--info)" strokeWidth="2" strokeDasharray="6 5" points={points(compare)} />}
      </svg>
      <div className="muted flex justify-between text-xs"><span>Low {formatUsd(min)}</span><span>High {formatUsd(max)}</span></div>
    </div>
  );
}

export function CandleChart({ klines }: { klines: Kline[] }) {
  if (klines.length < 2) return <div className="glass-soft p-4 text-sm muted">Data candlestick belum cukup.</div>;
  const width = 720; const height = 280; const pad = 24;
  const min = Math.min(...klines.map((k) => k.low)); const max = Math.max(...klines.map((k) => k.high)); const range = max - min || 1;
  const step = (width - pad * 2) / klines.length;
  const y = (value: number) => height - pad - ((value - min) / range) * (height - pad * 2);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Candlestick chart">
      {[0.25, 0.5, 0.75].map((ratio) => <line key={ratio} x1={pad} x2={width - pad} y1={height * ratio} y2={height * ratio} stroke="var(--border)" />)}
      {klines.map((k, index) => {
        const x = pad + index * step + step / 2;
        const up = k.close >= k.open;
        const color = up ? 'var(--success)' : 'var(--error)';
        const bodyY = y(Math.max(k.open, k.close));
        const bodyH = Math.max(2, Math.abs(y(k.open) - y(k.close)));
        return <g key={k.open_time}><line x1={x} x2={x} y1={y(k.high)} y2={y(k.low)} stroke={color} strokeWidth="1.5" /><rect x={x - Math.max(2, step * 0.32)} y={bodyY} width={Math.max(4, step * 0.64)} height={bodyH} fill={color} rx="1.5" /></g>;
      })}
    </svg>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="faint text-xs">—</span>;
  const width = 96; const height = 28; const min = Math.min(...values); const max = Math.max(...values); const range = max - min || 1;
  const points = values.map((value, index) => `${(index / (values.length - 1)) * width},${height - 3 - ((value - min) / range) * (height - 6)}`).join(' ');
  return <svg viewBox={`0 0 ${width} ${height}`} className="h-7 w-24"><polyline fill="none" stroke="var(--accent-3)" strokeWidth="2" points={points} /></svg>;
}
