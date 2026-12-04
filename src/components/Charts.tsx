import { useMemo, useRef, useState } from 'react';
import type { Kline } from '../lib/types';
import { formatNumber, formatUsd } from '../lib/utils';

export interface ChartLevels { entry?: number | null; takeProfit?: number | null; stopLoss?: number | null; liquidation?: number | null; breakEven?: number | null }

export function LineChart({ klines, compare, livePoints = [] }: { klines: Kline[]; compare?: Kline[]; livePoints?: { price: number; at: number }[] }) {
  const liveSeries = livePoints.length > 1 ? livePoints.map((point) => point.price) : klines.map((k) => k.close);
  if (liveSeries.length < 2) return <div className="glass-soft p-4 text-sm muted">Data chart belum cukup.</div>;
  const width = 720; const height = 260; const pad = 24;
  const all = [...liveSeries, ...(compare?.map((k) => k.close) ?? [])];
  const min = Math.min(...all); const max = Math.max(...all); const range = max - min || 1;
  const points = (series: number[]) => series.map((value, index) => `${pad + (index / Math.max(1, series.length - 1)) * (width - pad * 2)},${height - pad - ((value - min) / range) * (height - pad * 2)}`).join(' ');
  const last = liveSeries[liveSeries.length - 1];
  const lastX = width - pad;
  const lastY = height - pad - ((last - min) / range) * (height - pad * 2);
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Real-time line chart">
        {[0.25, 0.5, 0.75].map((ratio) => <line key={ratio} x1={pad} x2={width - pad} y1={height * ratio} y2={height * ratio} stroke="var(--border)" />)}
        <polyline fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={points(liveSeries)} />
        {compare && compare.length > 1 && <polyline fill="none" stroke="var(--info)" strokeWidth="2" strokeDasharray="6 5" points={points(compare.map((k) => k.close))} />}
        <circle cx={lastX} cy={lastY} r="5" fill="var(--accent-3)" stroke="var(--bg)" strokeWidth="2" />
        <text x={lastX - 8} y={Math.max(16, lastY - 10)} textAnchor="end" fontSize="13" fontWeight="800" fill="var(--accent-3)">{formatUsd(last)}</text>
      </svg>
      <div className="muted flex justify-between text-xs"><span>Low {formatUsd(min)}</span><span>{livePoints.length > 1 ? `Live ${livePoints.length} tick` : 'OHLCV Binance'}</span><span>High {formatUsd(max)}</span></div>
    </div>
  );
}

function smaSeries(values: number[], period: number): (number | null)[] {
  return values.map((_, index) => index + 1 < period ? null : values.slice(index + 1 - period, index + 1).reduce((a, b) => a + b, 0) / period);
}

function emaSeries(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = Array(values.length).fill(null);
  if (values.length < period) return out;
  let current = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = current;
  const multiplier = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) { current = (values[i] - current) * multiplier + current; out[i] = current; }
  return out;
}

export function CandleChart({ klines, levels, showVolume = true, showMovingAverages = true, showBollinger = false, showFibonacci = false, showSupportResistance = true }: {
  klines: Kline[]; levels?: ChartLevels; showVolume?: boolean; showMovingAverages?: boolean; showBollinger?: boolean; showFibonacci?: boolean; showSupportResistance?: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const width = 720; const height = 340; const padX = 18; const padTop = 16; const volumeHeight = showVolume ? 54 : 0; const priceHeight = height - padTop - volumeHeight - 22;
  const closes = useMemo(() => klines.map((k) => k.close), [klines]);
  const sma20 = useMemo(() => smaSeries(closes, 20), [closes]);
  const ema20 = useMemo(() => emaSeries(closes, 20), [closes]);
  const bollinger = useMemo(() => closes.map((_, index) => {
    if (index + 1 < 20) return { upper: null as number | null, lower: null as number | null };
    const slice = closes.slice(index + 1 - 20, index + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / 20;
    const std = Math.sqrt(slice.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 20);
    return { upper: mean + 2 * std, lower: mean - 2 * std };
  }), [closes]);

  if (klines.length < 2) return <div className="glass-soft p-4 text-sm muted">Data candlestick belum cukup.</div>;
  const levelValues = [levels?.entry, levels?.takeProfit, levels?.stopLoss, levels?.liquidation, levels?.breakEven].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const min = Math.min(...klines.map((k) => k.low), ...levelValues);
  const max = Math.max(...klines.map((k) => k.high), ...levelValues);
  const range = max - min || 1;
  const step = (width - padX * 2) / klines.length;
  const xAt = (index: number) => padX + index * step + step / 2;
  const y = (value: number) => padTop + ((max - value) / range) * priceHeight;
  const maxVolume = Math.max(...klines.map((k) => k.volume), 1);
  const selectedIndex = selected ?? klines.length - 1;
  const selectedKline = klines[selectedIndex];
  const support = Math.min(...klines.map((k) => k.low));
  const resistance = Math.max(...klines.map((k) => k.high));
  const fibLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((ratio) => ({ ratio, price: resistance - (resistance - support) * ratio }));
  const linePoints = (series: (number | null)[]) => series.map((value, index) => value === null ? null : `${xAt(index)},${y(value)}`).filter(Boolean).join(' ');
  const levelLines = [
    { label: 'Entry', value: levels?.entry, color: 'var(--info)' },
    { label: 'TP', value: levels?.takeProfit, color: 'var(--success)' },
    { label: 'SL', value: levels?.stopLoss, color: 'var(--error)' },
    { label: 'BE', value: levels?.breakEven, color: 'var(--accent-3)' },
    { label: 'Liq', value: levels?.liquidation, color: 'var(--warning)' },
  ].filter((item): item is { label: string; value: number; color: string } => typeof item.value === 'number' && item.value > 0);

  const pick = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = (clientX - rect.left) / rect.width;
    const index = Math.round(((ratio * width) - padX - step / 2) / step);
    setSelected(Math.max(0, Math.min(klines.length - 1, index)));
  };

  return (
    <div>
      <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} className="w-full touch-pan-y" role="img" aria-label="Candlestick chart" onPointerMove={(event) => pick(event.clientX)} onPointerDown={(event) => pick(event.clientX)}>
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => { const price = min + range * ratio; const yy = y(price); return <g key={ratio}><line x1={padX} x2={width - padX} y1={yy} y2={yy} stroke="var(--border)" strokeDasharray="3 5" /><text x={width - padX} y={yy - 3} textAnchor="end" fontSize="10" fill="var(--faint)">{formatUsd(price)}</text></g>; })}
        {showSupportResistance && <>
          <line x1={padX} x2={width - padX} y1={y(resistance)} y2={y(resistance)} stroke="var(--info)" strokeDasharray="2 5" opacity="0.7" />
          <line x1={padX} x2={width - padX} y1={y(support)} y2={y(support)} stroke="var(--info)" strokeDasharray="2 5" opacity="0.7" />
          <text x={padX} y={y(resistance) - 4} fontSize="10" fill="var(--info)">R {formatUsd(resistance)}</text>
          <text x={padX} y={y(support) + 12} fontSize="10" fill="var(--info)">S {formatUsd(support)}</text>
        </>}
        {showFibonacci && fibLevels.map((item) => <g key={item.ratio}><line x1={padX} x2={width - padX} y1={y(item.price)} y2={y(item.price)} stroke="var(--muted)" strokeDasharray="1 6" opacity="0.55" /><text x={padX + 42} y={y(item.price) - 3} fontSize="9" fill="var(--muted)">{Math.round(item.ratio * 1000) / 10}%</text></g>)}
        {klines.map((k, index) => {
          const x = xAt(index);
          const up = k.close >= k.open;
          const color = up ? 'var(--success)' : 'var(--error)';
          const bodyY = y(Math.max(k.open, k.close));
          const bodyH = Math.max(2, Math.abs(y(k.open) - y(k.close)));
          const volH = showVolume ? (k.volume / maxVolume) * (volumeHeight - 8) : 0;
          return <g key={k.open_time}>
            <line x1={x} x2={x} y1={y(k.high)} y2={y(k.low)} stroke={color} strokeWidth="1.4" />
            <rect x={x - Math.max(2, step * 0.32)} y={bodyY} width={Math.max(4, step * 0.64)} height={bodyH} fill={color} rx="1.5" />
            {showVolume && <rect x={x - Math.max(2, step * 0.3)} y={height - 18 - volH} width={Math.max(3, step * 0.6)} height={volH} fill={color} opacity="0.35" rx="1" />}
          </g>;
        })}
        {showMovingAverages && <><polyline fill="none" stroke="var(--warning)" strokeWidth="2" points={linePoints(sma20)} /><polyline fill="none" stroke="var(--info)" strokeWidth="2" points={linePoints(ema20)} /></>}
        {showBollinger && <><polyline fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="5 4" points={linePoints(bollinger.map((b) => b.upper))} /><polyline fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="5 4" points={linePoints(bollinger.map((b) => b.lower))} /></>}
        {levelLines.map((item) => <g key={item.label}><line x1={padX} x2={width - padX} y1={y(item.value)} y2={y(item.value)} stroke={item.color} strokeWidth="1.8" strokeDasharray="7 4" /><text x={padX + 4} y={y(item.value) - 4} fontSize="11" fontWeight="700" fill={item.color}>{item.label} {formatUsd(item.value)}</text></g>)}
        <line x1={xAt(selectedIndex)} x2={xAt(selectedIndex)} y1={padTop} y2={height - 18} stroke="var(--text)" strokeDasharray="3 4" opacity="0.55" />
      </svg>
      <div className="glass-soft mt-2 grid grid-cols-2 gap-2 p-3 text-xs sm:grid-cols-4">
        <span>Waktu<strong className="block text-sm">{new Date(selectedKline.open_time).toLocaleString('id-ID')}</strong></span>
        <span>OHLC<strong className="block text-sm">{formatUsd(selectedKline.open)} / {formatUsd(selectedKline.high)} / {formatUsd(selectedKline.low)} / {formatUsd(selectedKline.close)}</strong></span>
        <span>Change<strong className={`block text-sm ${selectedKline.close >= selectedKline.open ? 'text-[var(--success)]' : 'text-[var(--error)]'}`}>{formatNumber(((selectedKline.close - selectedKline.open) / selectedKline.open) * 100)}%</strong></span>
        <span>Volume<strong className="block text-sm">{formatNumber(selectedKline.volume, 2)}</strong></span>
      </div>
      <div className="muted mt-2 flex flex-wrap gap-3 text-xs"><span>Sentuh/geser chart untuk crosshair</span>{showMovingAverages && <span><i className="inline-block h-2 w-4 rounded bg-[var(--warning)]" /> SMA20 <i className="inline-block h-2 w-4 rounded bg-[var(--info)]" /> EMA20</span>}{showBollinger && <span>Bollinger 20</span>}{showVolume && <span>Volume bawah</span>}</div>
    </div>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="faint text-xs">—</span>;
  const width = 96; const height = 28; const min = Math.min(...values); const max = Math.max(...values); const range = max - min || 1;
  const points = values.map((value, index) => `${(index / (values.length - 1)) * width},${height - 3 - ((value - min) / range) * (height - 6)}`).join(' ');
  return <svg viewBox={`0 0 ${width} ${height}`} className="h-7 w-24"><polyline fill="none" stroke="var(--accent-3)" strokeWidth="2" points={points} /></svg>;
}
