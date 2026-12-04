import { useEffect, useMemo, useRef, useState } from 'react';
import { BellPlus, Pin, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { CryptoAlert, CryptoOverview, CryptoWatchlistItem, IndicatorSet, Kline, LadderOutput, PositionSizeOutput, Ticker24h, TradeJournalEntry, TradePlanOutput } from '../lib/types';
import { formatCompactUsd, formatNumber, formatUsd, isStale, timeAgo } from '../lib/utils';
import { CandleChart, LineChart, Sparkline } from '../components/Charts';
import { Card, EmptyState, ErrorBox, Field, Loading, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function CryptoPage() {
  const [overview, setOverview] = useState<CryptoOverview | null>(null);
  const [watchlist, setWatchlist] = useState<CryptoWatchlistItem[]>([]);
  const [alerts, setAlerts] = useState<CryptoAlert[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [klines, setKlines] = useState<Kline[]>([]);
  const [compareKlines, setCompareKlines] = useState<Kline[]>([]);
  const [indicators, setIndicators] = useState<IndicatorSet | null>(null);
  const [interval, setIntervalValue] = useState('1h');
  const [chartMode, setChartMode] = useState<'line' | 'candle'>('line');
  const [showVolume, setShowVolume] = useState(true);
  const [showMa, setShowMa] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showFib, setShowFib] = useState(false);
  const [showSr, setShowSr] = useState(true);
  const [tradeMode, setTradeMode] = useState<'spot' | 'futures'>('futures');
  const [tradeSide, setTradeSide] = useState<'long' | 'short'>('long');
  const [margin, setMargin] = useState('100');
  const [entryPrice, setEntryPrice] = useState('');
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [leverage, setLeverage] = useState('10');
  const [feePercent, setFeePercent] = useState('0.05');
  const [maintenancePercent, setMaintenancePercent] = useState('0.5');
  const [accountBalance, setAccountBalance] = useState('1000');
  const [riskPercent, setRiskPercent] = useState('1');
  const [ladderSteps, setLadderSteps] = useState('5');
  const [ladderSpacing, setLadderSpacing] = useState('2');
  const [tradePlan, setTradePlan] = useState<TradePlanOutput | null>(null);
  const [positionSize, setPositionSize] = useState<PositionSizeOutput | null>(null);
  const [ladder, setLadder] = useState<LadderOutput | null>(null);
  const [journal, setJournal] = useState<TradeJournalEntry[]>([]);
  const [journalReason, setJournalReason] = useState('');
  const [compare, setCompare] = useState(false);
  const [newSymbol, setNewSymbol] = useState('');
  const [groupName, setGroupName] = useState('Main');
  const [groupFilter, setGroupFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'manual' | 'price' | 'change'>('manual');
  const [alertKind, setAlertKind] = useState('above');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [live, setLive] = useState<{ price: number; change: number; at: number } | null>(null);
  const [livePoints, setLivePoints] = useState<{ price: number; at: number }[]>([]);
  const [wsStatus, setWsStatus] = useState('menghubungkan');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const reconnectRef = useRef(0);
  const lastTickRef = useRef(0);
  const lastKlineUpdateRef = useRef(0);

  const tickerMap = useMemo(() => new Map(overview?.tickers.map((ticker) => [ticker.symbol, ticker]) ?? []), [overview]);
  const selectedTicker: Ticker24h | undefined = tickerMap.get(selectedSymbol);
  const currentPrice = live?.price ?? selectedTicker?.price ?? klines[klines.length - 1]?.close ?? 0;
  const selectedMarketCap = overview?.market_caps.find((asset) => `${asset.symbol}USDT` === selectedSymbol || asset.symbol === selectedSymbol.replace('USDT', ''));
  const groups = useMemo(() => Array.from(new Set(watchlist.map((item) => item.group_name))), [watchlist]);
  const visibleWatchlist = useMemo(() => {
    let items = watchlist.filter((item) => (groupFilter === 'all' || item.group_name === groupFilter) && item.symbol.toLowerCase().includes(query.toLowerCase()));
    if (sort === 'price') items = [...items].sort((a, b) => (tickerMap.get(b.symbol)?.price ?? 0) - (tickerMap.get(a.symbol)?.price ?? 0));
    if (sort === 'change') items = [...items].sort((a, b) => (tickerMap.get(b.symbol)?.change_percent_24h ?? 0) - (tickerMap.get(a.symbol)?.change_percent_24h ?? 0));
    return items;
  }, [watchlist, groupFilter, query, sort, tickerMap]);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [overviewData, watchlistData, alertData, journalData] = await Promise.all([api.cryptoOverview(), api.listWatchlist(), api.listAlerts(), api.listTradeJournal()]);
      setOverview(overviewData); setWatchlist(watchlistData); setAlerts(alertData); setJournal(journalData);
      if (!overviewData.tickers.some((ticker) => ticker.symbol === selectedSymbol) && overviewData.tickers[0]) setSelectedSymbol(overviewData.tickers[0].symbol);
    } catch (err) { setError(String(err)); } finally { setLoading(false); }
  };

  const loadChart = async () => {
    try {
      const [series, compareSeries] = await Promise.all([
        api.cryptoKlines(selectedSymbol, interval, 120),
        compare && selectedSymbol !== 'BTCUSDT' ? api.cryptoKlines('BTCUSDT', interval, 120) : Promise.resolve([]),
      ]);
      setKlines(series); setCompareKlines(compareSeries);
      setLivePoints(series.slice(-80).map((kline) => ({ price: kline.close, at: kline.open_time })));
      setIndicators(await api.cryptoIndicators(series));
    } catch (err) { setError(String(err)); }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { loadChart(); }, [selectedSymbol, interval, compare]);

  useEffect(() => {
    let closed = false;
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    setLive(null);
    const connect = () => {
      if (closed) return;
      setWsStatus('menghubungkan');
      socket = new WebSocket(`wss://data-stream.binance.vision:443/ws/${selectedSymbol.toLowerCase()}@miniTicker`);
      socket.onopen = () => { reconnectRef.current = 0; setWsStatus('live'); };
      socket.onmessage = (event) => {
        try {
          if (document.hidden) return;
          const now = Date.now();
          if (now - lastTickRef.current < 1000) return;
          lastTickRef.current = now;
          const data = JSON.parse(event.data);
          const price = Number(data.c); const open = Number(data.o);
          if (Number.isFinite(price)) {
            setLive({ price, change: open ? ((price - open) / open) * 100 : 0, at: now });
            setLivePoints((current) => [...current.slice(-119), { price, at: now }]);
            if (now - lastKlineUpdateRef.current >= 5000) {
              lastKlineUpdateRef.current = now;
              setKlines((current) => current.length ? current.map((kline, index) => index === current.length - 1 ? { ...kline, close: price, high: Math.max(kline.high, price), low: Math.min(kline.low, price) } : kline) : current);
            }
          }
        } catch { /* ignore malformed tick */ }
      };
      socket.onclose = () => {
        if (closed) return;
        reconnectRef.current += 1;
        const delay = Math.min(30000, 1000 * 2 ** Math.min(5, reconnectRef.current));
        setWsStatus(`reconnect ${Math.round(delay / 1000)} dtk`);
        timer = window.setTimeout(connect, delay);
      };
      socket.onerror = () => setWsStatus('error');
    };
    connect();
    return () => { closed = true; if (timer) window.clearTimeout(timer); socket?.close(); };
  }, [selectedSymbol]);

  const run = async (fn: () => Promise<void>) => { setError(''); setSuccess(''); try { await fn(); } catch (err) { setError(String(err)); } };

  const calculateTrade = async () => {
    const entry = Number(entryPrice) || currentPrice;
    if (!entry || !currentPrice) throw new Error('Harga entry/current belum tersedia. Refresh market dulu.');
    const plan = await api.cryptoTradePlan({
      mode: tradeMode,
      side: tradeMode === 'spot' ? 'long' : tradeSide,
      margin_usdt: Number(margin),
      entry_price: entry,
      current_price: currentPrice,
      take_profit_price: Number(tpPrice) || null,
      stop_loss_price: Number(slPrice) || null,
      leverage: Number(leverage),
      fee_percent: Number(feePercent),
      maintenance_margin_percent: Number(maintenancePercent),
    });
    setTradePlan(plan);
    if (Number(slPrice) > 0) {
      setPositionSize(await api.cryptoPositionSize({ account_balance_usdt: Number(accountBalance), risk_percent: Number(riskPercent), entry_price: entry, stop_loss_price: Number(slPrice), leverage: tradeMode === 'spot' ? 1 : Number(leverage), fee_percent: Number(feePercent) }));
    } else setPositionSize(null);
    setLadder(await api.cryptoLadder({ side: tradeMode === 'spot' ? 'long' : tradeSide, total_margin_usdt: Number(margin), start_price: entry, steps: Number(ladderSteps), spacing_percent: Number(ladderSpacing), leverage: tradeMode === 'spot' ? 1 : Number(leverage) }));
  };

  useEffect(() => { if (currentPrice && !entryPrice) setEntryPrice(String(currentPrice)); }, [currentPrice, entryPrice]);
  useEffect(() => {
    if (!currentPrice || document.hidden) return;
    const timer = window.setTimeout(() => { calculateTrade().catch(() => undefined); }, 3000);
    return () => window.clearTimeout(timer);
  }, [tradeMode, tradeSide, margin, entryPrice, tpPrice, slPrice, leverage, feePercent, maintenancePercent, accountBalance, riskPercent, ladderSteps, ladderSpacing, currentPrice]);

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Crypto Intelligence" subtitle="Informasi pasar saja — tanpa custody dan tanpa trading otomatis. Harga tidak difabrikasi; cache lama diberi label stale." action={<button className="btn" onClick={load}><RefreshCw size={16} /> Refresh</button>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        {loading && !overview && <Loading label="Memuat market" />}
        {overview && <div className="grid gap-3 md:grid-cols-4">
          <Metric label="Total market cap" value={formatCompactUsd(overview.global?.total_market_cap_usd)} />
          <Metric label="Volume 24 jam" value={formatCompactUsd(overview.global?.total_volume_usd)} />
          <Metric label="Perubahan market cap" value={`${formatNumber(overview.global?.market_cap_change_24h_percent)}%`} />
          <Metric label="Dominasi BTC" value={`${formatNumber(overview.global?.btc_dominance_percent)}%`} />
        </div>}
        {overview?.errors.length ? <div className="mt-3"><ErrorBox message={overview.errors.join(' • ')} /></div> : null}
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {overview?.tickers.filter((ticker) => ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].includes(ticker.symbol)).map((ticker) => <button key={ticker.symbol} className="glass-soft p-3 text-left" onClick={() => setSelectedSymbol(ticker.symbol)}><strong>{ticker.symbol}</strong><p className="mt-1 text-2xl font-black">{formatUsd(ticker.price)}</p><p className={ticker.change_percent_24h >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]'}>{formatNumber(ticker.change_percent_24h)}% / 24 jam</p><p className="faint text-xs">{ticker.source} • {timeAgo(ticker.fetched_at)}{isStale(ticker.fetched_at) ? ' • stale' : ''}</p></button>)}
        </div>
      </Card>

      <Card>
        <SectionTitle title="Watchlist" subtitle="Tambah simbol USDT, pin favorit, kelompokkan, cari, dan urutkan." />
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <Field label="Simbol"><input className="input" value={newSymbol} onChange={(e) => setNewSymbol(e.target.value)} placeholder="BTC, ETHUSDT, SOL" /></Field>
          <Field label="Grup"><input className="input" value={groupName} onChange={(e) => setGroupName(e.target.value)} /></Field>
          <div className="flex items-end"><button className="btn btn-primary" onClick={() => run(async () => { await api.addWatchlist(newSymbol, groupName || 'Main'); setNewSymbol(''); setSuccess('Simbol ditambahkan.'); await load(); })}><Plus size={16} /> Tambah</button></div>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <Field label="Cari"><div className="relative"><Search className="muted absolute left-3 top-3" size={16} /><input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} /></div></Field>
          <Field label="Filter grup"><select className="input" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}><option value="all">Semua grup</option>{groups.map((group) => <option key={group}>{group}</option>)}</select></Field>
          <Field label="Urutkan"><select className="input" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="manual">Manual/pin</option><option value="price">Harga</option><option value="change">Perubahan %</option></select></Field>
        </div>
        <div className="mt-4 space-y-2">
          {visibleWatchlist.map((item) => {
            const ticker = tickerMap.get(item.symbol);
            return <div key={item.id} className="glass-soft flex flex-wrap items-center justify-between gap-3 p-3">
              <button className="text-left" onClick={() => setSelectedSymbol(item.symbol)}><strong>{item.symbol}</strong><span className="muted block text-xs">{item.group_name} • {ticker ? `${ticker.source} • ${timeAgo(ticker.fetched_at)}` : 'harga belum dimuat'}</span></button>
              <Sparkline values={klines.length && item.symbol === selectedSymbol ? klines.slice(-24).map((k) => k.close) : []} />
              <div className="text-right"><strong>{formatUsd(ticker?.price)}</strong><span className={ticker && ticker.change_percent_24h >= 0 ? 'block text-xs text-[var(--success)]' : 'block text-xs text-[var(--error)]'}>{ticker ? `${formatNumber(ticker.change_percent_24h)}%` : '—'}</span></div>
              <div className="flex gap-1">
                <button className="btn !px-2" title="Pin" onClick={() => run(async () => { await api.updateWatchlist(item.id, !item.pinned, item.group_name, item.position); await load(); })}><Pin size={15} className={item.pinned ? 'text-[var(--accent-3)]' : ''} /></button>
                <button className="btn !px-2" title="Hapus" onClick={() => run(async () => { await api.deleteWatchlist(item.id); await load(); })}><Trash2 size={15} /></button>
              </div>
            </div>;
          })}
          {!visibleWatchlist.length && <EmptyState title="Watchlist kosong" body="Tambahkan simbol untuk mulai memantau harga." />}
        </div>
      </Card>

      <Card>
        <SectionTitle title={`Detail ${selectedSymbol}`} subtitle="Chart memakai OHLCV Binance. Indikator dihitung lokal dari candle dan diberi label calculated." action={<StatusPill tone={wsStatus === 'live' ? 'success' : 'warning'}>WebSocket {wsStatus}</StatusPill>} />
        <div className="grid gap-3 md:grid-cols-4">
          <Metric label="Harga REST" value={formatUsd(selectedTicker?.price)} />
          <Metric label="Harga live WS" value={live ? formatUsd(live.price) : 'Menunggu tick'} />
          <Metric label="High / Low 24j" value={`${formatUsd(selectedTicker?.high_24h)} / ${formatUsd(selectedTicker?.low_24h)}`} />
          <Metric label="Market cap" value={formatCompactUsd(selectedMarketCap?.market_cap_usd)} />
          <Metric label="Volume quote" value={formatCompactUsd(selectedTicker?.quote_volume_24h)} />
          <Metric label="Sumber" value={selectedTicker?.source ?? '—'} />
          <Metric label="Update" value={selectedTicker ? timeAgo(selectedTicker.fetched_at) : '—'} />
          <Metric label="WS age" value={live ? `${Math.max(0, Math.round((Date.now() - live.at) / 1000))} dtk` : '—'} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {['1m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d', '1w'].map((value) => <button key={value} className={`btn ${interval === value ? 'btn-primary' : ''}`} onClick={() => setIntervalValue(value)}>{value}</button>)}
          <button className={`btn ${chartMode === 'line' ? 'btn-primary' : ''}`} onClick={() => setChartMode('line')}>Line</button>
          <button className={`btn ${chartMode === 'candle' ? 'btn-primary' : ''}`} onClick={() => setChartMode('candle')}>Candle</button>
          <label className="chip"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Bandingkan BTC</label>
        </div>
        {chartMode === 'candle' && <div className="mt-2 flex flex-wrap gap-2">
          <label className="chip"><input type="checkbox" checked={showVolume} onChange={(e) => setShowVolume(e.target.checked)} /> Volume</label>
          <label className="chip"><input type="checkbox" checked={showMa} onChange={(e) => setShowMa(e.target.checked)} /> SMA/EMA</label>
          <label className="chip"><input type="checkbox" checked={showBollinger} onChange={(e) => setShowBollinger(e.target.checked)} /> Bollinger</label>
          <label className="chip"><input type="checkbox" checked={showFib} onChange={(e) => setShowFib(e.target.checked)} /> Fibonacci</label>
          <label className="chip"><input type="checkbox" checked={showSr} onChange={(e) => setShowSr(e.target.checked)} /> Support/Resistance</label>
        </div>}
        <div className="mt-4">{chartMode === 'line' ? <LineChart klines={klines} compare={compare ? compareKlines : undefined} livePoints={livePoints} /> : <CandleChart klines={klines} levels={{ entry: Number(entryPrice) || currentPrice, takeProfit: Number(tpPrice) || null, stopLoss: Number(slPrice) || null, liquidation: tradePlan?.liquidation_price, breakEven: tradePlan?.break_even_price }} showVolume={showVolume} showMovingAverages={showMa} showBollinger={showBollinger} showFibonacci={showFib} showSupportResistance={showSr} />}</div>
        {indicators && <div className="mt-4 grid gap-3 md:grid-cols-4">
          <Metric label="SMA 20 (calc)" value={formatUsd(indicators.sma_20)} />
          <Metric label="EMA 20 (calc)" value={formatUsd(indicators.ema_20)} />
          <Metric label="RSI 14 (calc)" value={formatNumber(indicators.rsi_14)} />
          <Metric label="ATR 14 (calc)" value={formatUsd(indicators.atr_14)} />
          <Metric label="MACD (calc)" value={formatNumber(indicators.macd, 4)} />
          <Metric label="MACD signal" value={formatNumber(indicators.macd_signal, 4)} />
          <Metric label="Bollinger atas" value={formatUsd(indicators.bollinger_upper)} />
          <Metric label="Bollinger bawah" value={formatUsd(indicators.bollinger_lower)} />
        </div>}
      </Card>

      <Card>
        <SectionTitle title="Tools Trading — Simulasi Spot & Futures" subtitle="Kalkulator edukasi saja: tidak memasang order dan tidak memakai API key exchange. TP/SL digambar di chart; likuidasi adalah estimasi isolated sederhana." />
        <div className="flex flex-wrap gap-2">
          <button className={`btn ${tradeMode === 'spot' ? 'btn-primary' : ''}`} onClick={() => setTradeMode('spot')}>Spot</button>
          <button className={`btn ${tradeMode === 'futures' ? 'btn-primary' : ''}`} onClick={() => setTradeMode('futures')}>Futures</button>
          <button className={`btn ${tradeSide === 'long' ? 'btn-primary' : ''}`} onClick={() => setTradeSide('long')}>Long</button>
          <button className={`btn ${tradeSide === 'short' ? 'btn-primary' : ''}`} disabled={tradeMode === 'spot'} onClick={() => setTradeSide('short')}>Short</button>
          <button className="btn" onClick={() => { setEntryPrice(String(currentPrice)); setTpPrice(String(currentPrice * (tradeSide === 'short' ? 0.95 : 1.05))); setSlPrice(String(currentPrice * (tradeSide === 'short' ? 1.025 : 0.975))); }}>Isi TP/SL 5% / 2.5%</button>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Field label="Margin / modal (USDT)"><input className="input" type="number" value={margin} onChange={(e) => setMargin(e.target.value)} /></Field>
          <Field label="Entry price"><input className="input" type="number" value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} /></Field>
          <Field label="Harga sekarang"><input className="input" value={currentPrice ? String(currentPrice) : ''} readOnly /></Field>
          <Field label="Take Profit (TP)"><input className="input" type="number" value={tpPrice} onChange={(e) => setTpPrice(e.target.value)} /></Field>
          <Field label="Stop Loss (SL)"><input className="input" type="number" value={slPrice} onChange={(e) => setSlPrice(e.target.value)} /></Field>
          <Field label="Leverage futures"><input className="input" type="number" disabled={tradeMode === 'spot'} value={tradeMode === 'spot' ? '1' : leverage} onChange={(e) => setLeverage(e.target.value)} /></Field>
          <Field label="Fee per sisi (%)"><input className="input" type="number" step="0.01" value={feePercent} onChange={(e) => setFeePercent(e.target.value)} /></Field>
          <Field label="Maintenance margin (%)"><input className="input" type="number" step="0.1" disabled={tradeMode === 'spot'} value={maintenancePercent} onChange={(e) => setMaintenancePercent(e.target.value)} /></Field>
          <Field label="Saldo akun (USDT)"><input className="input" type="number" value={accountBalance} onChange={(e) => setAccountBalance(e.target.value)} /></Field>
          <Field label="Risiko per trade (%)"><input className="input" type="number" step="0.1" value={riskPercent} onChange={(e) => setRiskPercent(e.target.value)} /></Field>
          <Field label="Ladder mancing: jumlah entry"><input className="input" type="number" value={ladderSteps} onChange={(e) => setLadderSteps(e.target.value)} /></Field>
          <Field label="Ladder spacing (%)"><input className="input" type="number" step="0.1" value={ladderSpacing} onChange={(e) => setLadderSpacing(e.target.value)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => run(async () => { await calculateTrade(); setSuccess('Perhitungan trading diperbarui.'); })}>Hitung ulang</button>
          <button className="btn" onClick={() => run(async () => {
            if (Number(tpPrice) > 0) await api.saveAlert(selectedSymbol, tradeSide === 'short' ? 'below' : 'above', Number(tpPrice));
            if (Number(slPrice) > 0) await api.saveAlert(selectedSymbol, tradeSide === 'short' ? 'above' : 'below', Number(slPrice));
            setSuccess('Alert TP/SL lokal dibuat. Ini alert harga, bukan order exchange.'); await load();
          })}>Buat alert TP/SL</button>
          <button className="btn" onClick={() => run(async () => {
            if (!tradePlan) throw new Error('Hitung rencana trading dulu sebelum menyimpan jurnal.');
            const saved = await api.saveTradeJournal({ symbol: selectedSymbol, mode: tradeMode, side: tradeMode === 'spot' ? 'long' : tradeSide, margin_usdt: Number(margin), entry_price: Number(entryPrice) || currentPrice, take_profit_price: Number(tpPrice) || null, stop_loss_price: Number(slPrice) || null, leverage: tradeMode === 'spot' ? 1 : Number(leverage), quantity: tradePlan.quantity, risk_reward: tradePlan.risk_reward, reason: journalReason, outcome: 'open', pnl_usdt: null });
            setJournal((current) => [saved, ...current]); setJournalReason(''); setSuccess('Setup simulasi disimpan ke jurnal trading.');
          })}>Simpan ke Jurnal</button>
        </div>
        <div className="mt-3"><Field label="Alasan entry untuk jurnal"><input className="input" value={journalReason} onChange={(e) => setJournalReason(e.target.value)} placeholder="Contoh: breakout + RSI naik, risk 1%" /></Field></div>
        {tradePlan && <div className="mt-4 grid gap-3 md:grid-cols-4">
          <Metric label="Quantity" value={`${formatNumber(tradePlan.quantity, 6)} ${selectedSymbol.replace('USDT', '')}`} />
          <Metric label="Notional" value={formatUsd(tradePlan.notional_usdt)} />
          <Metric label="PnL sekarang" value={`${formatUsd(tradePlan.pnl_current_usdt)} (${formatNumber(tradePlan.roi_current_percent)}%)`} />
          <Metric label="Fee estimasi" value={formatUsd(tradePlan.fee_estimate_usdt)} />
          <Metric label="PnL di TP" value={tradePlan.pnl_tp_usdt === null ? 'Isi TP' : `${formatUsd(tradePlan.pnl_tp_usdt)} (${formatNumber(tradePlan.roi_tp_percent)}%)`} />
          <Metric label="PnL di SL" value={tradePlan.pnl_sl_usdt === null ? 'Isi SL' : `${formatUsd(tradePlan.pnl_sl_usdt)} (${formatNumber(tradePlan.roi_sl_percent)}%)`} />
          <Metric label="Risk : Reward" value={tradePlan.risk_reward === null ? '—' : `1 : ${formatNumber(tradePlan.risk_reward, 2)}`} />
          <Metric label="Break-even" value={formatUsd(tradePlan.break_even_price)} />
          <Metric label="Likuidasi estimasi" value={tradePlan.liquidation_price === null ? 'Spot / tidak ada' : formatUsd(tradePlan.liquidation_price)} />
          <Metric label="Saran qty by risk" value={positionSize ? `${formatNumber(positionSize.quantity, 6)} • margin ${formatUsd(positionSize.margin_required_usdt)}` : 'Isi SL'} />
          <Metric label="Risiko USDT" value={positionSize ? formatUsd(positionSize.risk_usdt) : '—'} />
          <Metric label="Avg entry ladder" value={ladder ? formatUsd(ladder.average_entry_price) : '—'} />
        </div>}
        {ladder && <div className="mt-4">
          <SectionTitle title="Ladder Mancing / DCA" subtitle="Simulasi entry bertahap dengan margin dibagi rata. Long menurun, short menaik sesuai spacing." />
          <div className="grid gap-2 md:grid-cols-3">{ladder.entries.map((entry, index) => <div key={index} className="glass-soft p-3 text-sm"><strong>Entry {index + 1}</strong><span className="muted block">{formatUsd(entry.price)} • margin {formatUsd(entry.margin_usdt)} • qty {formatNumber(entry.quantity, 6)}</span></div>)}</div>
        </div>}
      </Card>

      <Card>
        <SectionTitle title="Trading Journal" subtitle="Catatan setup simulasi untuk evaluasi pribadi. Win-rate dihitung dari entri yang sudah ditandai win/loss." />
        <div className="grid gap-3 md:grid-cols-4">
          <Metric label="Total setup" value={String(journal.length)} />
          <Metric label="Open" value={String(journal.filter((item) => item.outcome === 'open').length)} />
          <Metric label="Win-rate" value={journal.some((item) => item.outcome === 'win' || item.outcome === 'loss') ? `${formatNumber((journal.filter((item) => item.outcome === 'win').length / journal.filter((item) => item.outcome === 'win' || item.outcome === 'loss').length) * 100)}%` : '—'} />
          <Metric label="PnL tercatat" value={formatUsd(journal.reduce((sum, item) => sum + (item.pnl_usdt ?? 0), 0))} />
        </div>
        <div className="mt-4 space-y-2">{journal.map((item) => <div key={item.id} className="glass-soft p-3"><div className="flex flex-wrap items-start justify-between gap-2"><span><strong>{item.symbol} • {item.mode} {item.side}</strong><span className="muted block text-sm">Entry {formatUsd(item.entry_price)} • TP {item.take_profit_price ? formatUsd(item.take_profit_price) : '—'} • SL {item.stop_loss_price ? formatUsd(item.stop_loss_price) : '—'} • R:R {item.risk_reward ? `1:${formatNumber(item.risk_reward, 2)}` : '—'}</span><span className="faint block text-xs">{item.reason || 'Tanpa alasan'} • {new Date(item.created_at).toLocaleString('id-ID')}</span></span><span className="flex gap-2">{(['win', 'loss', 'breakeven'] as const).map((outcome) => <button key={outcome} className={`btn !px-2 ${item.outcome === outcome ? 'btn-primary' : ''}`} onClick={() => run(async () => { const pnl = outcome === 'win' ? tradePlan?.pnl_tp_usdt ?? item.pnl_usdt : outcome === 'loss' ? tradePlan?.pnl_sl_usdt ?? item.pnl_usdt : 0; const saved = await api.saveTradeJournal({ ...item, outcome, pnl_usdt: pnl }); setJournal((current) => current.map((entry) => entry.id === saved.id ? saved : entry)); })}>{outcome}</button>)}<button className="btn !px-2" onClick={() => run(async () => { await api.deleteTradeJournal(item.id); setJournal((current) => current.filter((entry) => entry.id !== item.id)); })}><Trash2 size={15} /></button></span></div></div>)}{!journal.length && <p className="muted text-sm">Belum ada jurnal. Buat setup di kalkulator lalu tekan Simpan ke Jurnal.</p>}</div>
      </Card>

      <Card>
        <SectionTitle title="Alert Harga" subtitle="Alert dievaluasi saat overview diperbarui dan membuat notifikasi lokal yang ter-dedupe." />
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <Field label="Kondisi"><select className="input" value={alertKind} onChange={(e) => setAlertKind(e.target.value)}><option value="above">Harga di atas</option><option value="below">Harga di bawah</option><option value="percent_move">Gerakan % 24 jam</option></select></Field>
          <Field label="Threshold"><input className="input" type="number" value={alertThreshold} onChange={(e) => setAlertThreshold(e.target.value)} /></Field>
          <div className="flex items-end"><button className="btn btn-primary" onClick={() => run(async () => { await api.saveAlert(selectedSymbol, alertKind, Number(alertThreshold)); setAlertThreshold(''); setSuccess('Alert dibuat.'); await load(); })}><BellPlus size={16} /> Buat alert</button></div>
        </div>
        <div className="mt-4 space-y-2">{alerts.map((alert) => <div key={alert.id} className="glass-soft flex items-center justify-between p-3"><span><strong>{alert.symbol}</strong><span className="muted block text-sm">{alert.kind} {alert.threshold} • terakhir {alert.last_triggered_at ?? 'belum'}</span></span><button className="btn !px-2" onClick={() => run(async () => { await api.deleteAlert(alert.id); await load(); })}><Trash2 size={15} /></button></div>)}{!alerts.length && <p className="muted text-sm">Belum ada alert.</p>}</div>
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 break-words font-extrabold">{value}</p></div>;
}
