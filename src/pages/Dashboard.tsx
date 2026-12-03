import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Bell, CalendarPlus, CheckSquare, CloudSun, Eye, EyeOff, NotebookPen, Plus, RefreshCw, Server, Settings2, TrendingUp, Waves } from 'lucide-react';
import { api } from '../lib/api';
import type { CalendarEvent, CryptoOverview, DashboardWidget, EarthquakeRecord, Note, NotificationItem, PageId, TaskItem, VpsServer, WeatherSummary } from '../lib/types';
import { formatCompactUsd, formatDateTime, formatNumber, formatUsd, isStale, timeAgo } from '../lib/utils';
import { Card, EmptyState, ErrorBox, Loading, SectionTitle, StatusPill } from '../components/ui';

const widgetTitles: Record<string, string> = {
  clock: 'Jam & Tanggal', weather: 'Cuaca BMKG', vps: 'Saku VPS', crypto: 'Crypto Watchlist', earthquake: 'Gempa Terbaru', schedule: 'Jadwal Berikutnya', notes: 'Catatan Terakhir', tasks: 'Tugas', notifications: 'Notifikasi', quick_actions: 'Aksi Cepat',
};

export function Dashboard({ navigate, settings }: { navigate: (page: PageId) => void; settings: Record<string, string> }) {
  const [now, setNow] = useState(new Date());
  const [widgets, setWidgets] = useState<DashboardWidget[]>([]);
  const [editing, setEditing] = useState(false);
  const [servers, setServers] = useState<VpsServer[]>([]);
  const [crypto, setCrypto] = useState<CryptoOverview | null>(null);
  const [quakes, setQuakes] = useState<EarthquakeRecord[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);

  const load = async (refreshProviders = false) => {
    setLoading(true); setError('');
    try {
      const [layout, serverList, eventList, noteList, taskList, notificationList] = await Promise.all([
        api.dashboardLayout(), api.listVpsServers(), api.listEvents(), api.listNotes(undefined, false), api.listTasks(), api.listNotifications(),
      ]);
      setWidgets(layout); setServers(serverList); setEvents(eventList); setNotes(noteList); setTasks(taskList); setNotifications(notificationList);
      if (refreshProviders) {
        const [overview, quakeRefresh] = await Promise.all([api.cryptoOverview(), api.earthquakeRefresh()]);
        setCrypto(overview); setQuakes(quakeRefresh.records);
      } else {
        setQuakes(await api.listEarthquakes());
        api.cryptoOverview().then(setCrypto).catch((err) => setError(String(err)));
      }
      if (settings.bmkg_adm4) api.weatherFetch(settings.bmkg_adm4).then(setWeather).catch((err) => setError(String(err)));
    } catch (err) {
      setError(String(err));
    } finally { setLoading(false); }
  };

  useEffect(() => { load(false); }, [settings.bmkg_adm4]);

  const visibleWidgets = useMemo(() => [...widgets].sort((a, b) => a.position - b.position).filter((widget) => editing || widget.visible), [widgets, editing]);
  const greeting = now.getHours() < 11 ? 'Selamat pagi' : now.getHours() < 15 ? 'Selamat siang' : now.getHours() < 19 ? 'Selamat sore' : 'Selamat malam';
  const upcoming = events.filter((event) => new Date(event.starts_at).getTime() >= Date.now() - 3600000).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 3);
  const openTasks = tasks.filter((task) => !task.completed).slice(0, 4);
  const unread = notifications.filter((item) => !item.read).length;

  const updateWidget = async (widgetId: string, patch: Partial<DashboardWidget>) => {
    const next = widgets.map((widget) => widget.widget_id === widgetId ? { ...widget, ...patch } : widget);
    setWidgets(next); await api.saveDashboardLayout(next);
  };
  const move = async (widgetId: string, direction: -1 | 1) => {
    const sorted = [...widgets].sort((a, b) => a.position - b.position);
    const index = sorted.findIndex((widget) => widget.widget_id === widgetId);
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= sorted.length) return;
    const next = sorted.map((widget, i) => ({ ...widget, position: i === index ? swap : i === swap ? index : i }));
    setWidgets(next); await api.saveDashboardLayout(next);
  };

  const renderWidget = (widget: DashboardWidget) => {
    const wide = widget.size === 'wide';
    const shell = (children: React.ReactNode) => (
      <div className={wide ? 'md:col-span-2' : ''} key={widget.widget_id}>
        <Card className="h-full">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-extrabold">{widgetTitles[widget.widget_id] ?? widget.widget_id}</h3>
            {editing && <div className="flex gap-1">
              <button className="btn !px-2 !py-1" onClick={() => move(widget.widget_id, -1)} aria-label="Naik"><ArrowUp size={15} /></button>
              <button className="btn !px-2 !py-1" onClick={() => move(widget.widget_id, 1)} aria-label="Turun"><ArrowDown size={15} /></button>
              <button className="btn !px-2 !py-1" onClick={() => updateWidget(widget.widget_id, { size: wide ? 'standard' : 'wide' })}>Ukuran</button>
              <button className="btn !px-2 !py-1" onClick={() => updateWidget(widget.widget_id, { visible: !widget.visible })}>{widget.visible ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>}
          </div>
          {!widget.visible && editing ? <p className="muted text-sm">Widget disembunyikan.</p> : children}
        </Card>
      </div>
    );

    switch (widget.widget_id) {
      case 'clock': return shell(<div><p className="text-4xl font-black tracking-tight">{now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p><p className="muted mt-1">{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p><button className="btn mt-3" onClick={() => navigate('time')}>Jam dunia</button></div>);
      case 'weather': return shell(settings.bmkg_adm4 ? (weather ? <div><div className="flex items-center gap-2"><CloudSun className="text-[var(--accent-3)]" /><strong>{weather.location}</strong></div><p className="mt-2 text-3xl font-black">{weather.temperature_c ?? '—'}°C</p><p className="muted">{weather.description} • Lembap {weather.humidity_percent ?? '—'}% • Angin {weather.wind_kmh ?? '—'} km/j</p><p className="faint mt-2 text-xs">Sumber: BMKG • {timeAgo(weather.fetched_at)}</p></div> : <Loading label="Memuat cuaca" />) : <EmptyState title="Cuaca belum dikonfigurasi" body="Isi kode adm4 BMKG di Settings untuk menampilkan prakiraan resmi." action={<button className="btn btn-primary" onClick={() => navigate('settings')}>Atur BMKG</button>} />);
      case 'vps': return shell(servers.length ? <div className="space-y-2">{servers.slice(0, 3).map((server) => <button key={server.id} className="glass-soft flex w-full items-center justify-between p-3 text-left" onClick={() => navigate('vps')}><span><strong>{server.name}</strong><span className="muted block text-xs">{server.username}@{server.host}:{server.port}</span></span><StatusPill tone={server.status === 'online' ? 'success' : server.status === 'error' ? 'error' : 'muted'}>{server.status}</StatusPill></button>)}</div> : <EmptyState title="Belum ada VPS" body="Tambahkan profil server untuk monitoring dan terminal SSH." action={<button className="btn btn-primary" onClick={() => navigate('vps')}><Server size={16} /> Tambah VPS</button>} />);
      case 'crypto': return shell(crypto ? <div><div className="space-y-2">{crypto.tickers.slice(0, 4).map((ticker) => <div key={ticker.symbol} className="flex items-center justify-between"><span><strong>{ticker.symbol}</strong><span className="muted block text-xs">{ticker.source} • {timeAgo(ticker.fetched_at)}{isStale(ticker.fetched_at) ? ' • stale' : ''}</span></span><span className="text-right"><strong>{formatUsd(ticker.price)}</strong><span className={ticker.change_percent_24h >= 0 ? 'block text-xs text-[var(--success)]' : 'block text-xs text-[var(--error)]'}>{formatNumber(ticker.change_percent_24h)}%</span></span></div>)}</div><p className="muted mt-3 text-sm">Total market cap: {formatCompactUsd(crypto.global?.total_market_cap_usd)}</p><button className="btn mt-3" onClick={() => navigate('crypto')}><TrendingUp size={16} /> Buka Crypto</button></div> : <Loading label="Memuat market" />);
      case 'earthquake': return shell(quakes[0] ? <div><div className="flex items-center gap-2"><Waves className="text-[var(--accent-3)]" /><strong>M{quakes[0].magnitude ?? '?'} — {quakes[0].location}</strong></div><p className="muted mt-2 text-sm">{formatDateTime(quakes[0].occurred_at)} • Kedalaman {quakes[0].depth_km ?? '?'} km</p><p className="faint mt-2 text-xs">Sumber: BMKG • update {timeAgo(quakes[0].fetched_at)}</p><button className="btn mt-3" onClick={() => navigate('gempa')}>Lihat gempa</button></div> : <EmptyState title="Belum ada data gempa tersimpan" body="Refresh feed BMKG untuk mengambil informasi terbaru." action={<button className="btn btn-primary" onClick={() => load(true)}>Refresh BMKG</button>} />);
      case 'schedule': return shell(upcoming.length ? <div className="space-y-2">{upcoming.map((event) => <div key={event.id} className="glass-soft p-3"><strong>{event.title}</strong><p className="muted text-sm">{formatDateTime(event.starts_at)} • {event.category}</p></div>)}</div> : <EmptyState title="Tidak ada jadwal dekat" body="Buat event untuk melihat agenda berikutnya di dashboard." action={<button className="btn btn-primary" onClick={() => navigate('calendar')}><CalendarPlus size={16} /> Buat event</button>} />);
      case 'notes': return shell(notes.length ? <div className="space-y-2">{notes.slice(0, 3).map((note) => <button key={note.id} className="glass-soft w-full p-3 text-left" onClick={() => navigate('notes')}><strong>{note.title || 'Tanpa judul'}</strong><p className="muted line-clamp-2 text-sm">{note.body || 'Catatan kosong'}</p></button>)}</div> : <EmptyState title="Belum ada catatan" body="Catatan lokal akan muncul di sini." action={<button className="btn btn-primary" onClick={() => navigate('notes')}><NotebookPen size={16} /> Buat catatan</button>} />);
      case 'tasks': return shell(openTasks.length ? <div className="space-y-2">{openTasks.map((task) => <div key={task.id} className="glass-soft flex items-center justify-between p-3"><span><strong>{task.title}</strong><span className="muted block text-xs">{task.due_at ? formatDateTime(task.due_at) : 'Tanpa tenggat'}</span></span><StatusPill tone={task.priority === 'high' ? 'error' : task.priority === 'low' ? 'muted' : 'warning'}>{task.priority}</StatusPill></div>)}</div> : <EmptyState title="Semua tugas selesai" body="Tambahkan tugas baru dari modul Tasks." action={<button className="btn btn-primary" onClick={() => navigate('tasks')}><CheckSquare size={16} /> Tambah tugas</button>} />);
      case 'notifications': return shell(<div><p className="text-3xl font-black">{unread}</p><p className="muted">notifikasi belum dibaca</p><button className="btn mt-3" onClick={() => navigate('notifications')}><Bell size={16} /> Buka pusat notifikasi</button></div>);
      case 'quick_actions': return shell(<div className="grid grid-cols-2 gap-2"><button className="btn" onClick={() => navigate('calendar')}><CalendarPlus size={16} /> Event</button><button className="btn" onClick={() => navigate('tasks')}><CheckSquare size={16} /> Tugas</button><button className="btn" onClick={() => navigate('notes')}><NotebookPen size={16} /> Catatan</button><button className="btn" onClick={() => navigate('vps')}><Server size={16} /> VPS</button></div>);
      default: return shell(<p className="muted text-sm">Widget tidak dikenal.</p>);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="accent text-sm font-bold">{greeting}, Astr</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">Command Center</h1>
            <p className="muted mt-1">{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} • {now.toLocaleTimeString('id-ID')}</p>
          </div>
          <div className="flex gap-2">
            <button className="btn" onClick={() => load(true)}><RefreshCw size={16} /> Refresh</button>
            <button className="btn" onClick={() => setEditing(!editing)}><Settings2 size={16} /> {editing ? 'Selesai' : 'Atur widget'}</button>
          </div>
        </div>
      </Card>
      {error && <ErrorBox message={error} />}
      {loading && widgets.length === 0 ? <Loading label="Memuat dashboard" /> : <div className="grid gap-4 md:grid-cols-2">{visibleWidgets.map(renderWidget)}</div>}
      <Card>
        <SectionTitle title="Status data" subtitle="Provider gagal tidak diganti data palsu; cache lama diberi label stale." action={<button className="btn" onClick={() => navigate('settings')}><Plus size={16} /> Preferensi</button>} />
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={crypto?.errors.length ? 'warning' : 'success'}>Crypto {crypto?.errors.length ? 'sebagian gagal' : 'siap'}</StatusPill>
          <StatusPill tone={quakes.length ? 'success' : 'muted'}>BMKG {quakes.length ? `${quakes.length} record lokal` : 'belum refresh'}</StatusPill>
          <StatusPill tone={api.isTauri ? 'success' : 'warning'}>{api.isTauri ? 'Mode Android/Tauri' : 'Preview browser'}</StatusPill>
        </div>
      </Card>
    </div>
  );
}
