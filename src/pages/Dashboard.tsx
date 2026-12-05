import { useEffect, useMemo, useState } from 'react';
import { Bell, Bitcoin, CalendarDays, CheckSquare, Clock3, Newspaper, NotebookPen, RefreshCw, Server, Settings, Waves, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import type { CalendarEvent, CryptoOverview, EarthquakeRecord, NotificationItem, PageId, TaskItem, VpsServer } from '../lib/types';
import { formatDateTime, formatNumber, formatUsd, timeAgo } from '../lib/utils';
import { Card, ErrorBox, Loading, SectionTitle, StatusPill } from '../components/ui';

const modules: { id: PageId; label: string; desc: string; icon: typeof Server }[] = [
  { id: 'vps', label: 'Saku VPS', desc: 'SSH, HP ini, terminal', icon: Server },
  { id: 'crypto', label: 'Crypto', desc: 'Harga & watchlist', icon: Bitcoin },
  { id: 'news', label: 'Berita', desc: 'Finansial global', icon: Newspaper },
  { id: 'gempa', label: 'Gempa', desc: 'Info BMKG', icon: Waves },
  { id: 'calendar', label: 'Kalender', desc: 'Jadwal & reminder', icon: CalendarDays },
  { id: 'notes', label: 'Catatan', desc: 'Notes lokal', icon: NotebookPen },
  { id: 'tasks', label: 'Tugas', desc: 'To-do harian', icon: CheckSquare },
  { id: 'time', label: 'Waktu', desc: 'Jam dunia', icon: Clock3 },
  { id: 'utilities', label: 'Utilitas', desc: 'Tools cepat', icon: Wrench },
  { id: 'notifications', label: 'Notifikasi', desc: 'Pusat info', icon: Bell },
  { id: 'settings', label: 'Settings', desc: 'Tema & data', icon: Settings },
];

let cachedCryptoOverview: { at: number; value: CryptoOverview } | null = null;

async function loadCryptoOverviewCached(force = false) {
  if (!force && cachedCryptoOverview && Date.now() - cachedCryptoOverview.at < 60000) return cachedCryptoOverview.value;
  const value = await api.cryptoOverview();
  cachedCryptoOverview = { at: Date.now(), value };
  return value;
}

export function Dashboard({ navigate }: { navigate: (page: PageId) => void; settings: Record<string, string> }) {
  const [now, setNow] = useState(new Date());
  const [servers, setServers] = useState<VpsServer[]>([]);
  const [crypto, setCrypto] = useState<CryptoOverview | null>(null);
  const [quakes, setQuakes] = useState<EarthquakeRecord[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);

  const load = async (refreshProviders = false) => {
    setLoading(true); setError('');
    try {
      const [serverList, eventList, taskList, notificationList, quakeList] = await Promise.all([
        api.listVpsServers(), api.listEvents(), api.listTasks(), api.listNotifications(), api.listEarthquakes(),
      ]);
      setServers(serverList); setEvents(eventList); setTasks(taskList); setNotifications(notificationList); setQuakes(quakeList);
      if (refreshProviders) {
        const [overview, quakeRefresh] = await Promise.all([loadCryptoOverviewCached(true), api.earthquakeRefresh()]);
        setCrypto(overview); setQuakes(quakeRefresh.records);
      } else {
        loadCryptoOverviewCached().then(setCrypto).catch((err) => setError(String(err)));
      }
    } catch (err) {
      setError(String(err));
    } finally { setLoading(false); }
  };

  useEffect(() => { load(false); }, []);

  const greeting = now.getHours() < 11 ? 'Selamat pagi' : now.getHours() < 15 ? 'Selamat siang' : now.getHours() < 19 ? 'Selamat sore' : 'Selamat malam';
  const openTasks = tasks.filter((task) => !task.completed);
  const unread = notifications.filter((item) => !item.read).length;
  const nextEvent = useMemo(() => events.filter((event) => new Date(event.starts_at).getTime() >= Date.now() - 3600000).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0], [events]);
  const btc = crypto?.tickers.find((ticker) => ticker.symbol === 'BTCUSDT') ?? crypto?.tickers[0];
  const latestQuake = quakes[0];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="accent text-sm font-bold">{greeting}, Astr</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">NEXORA</h1>
            <p className="muted mt-1 text-sm">{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })} • {now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>
          </div>
          <button className="btn !px-3" onClick={() => load(true)} aria-label="Refresh ringkasan"><RefreshCw size={17} /></button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Summary label="Tugas terbuka" value={String(openTasks.length)} onClick={() => navigate('tasks')} />
          <Summary label="Notifikasi" value={String(unread)} onClick={() => navigate('notifications')} />
          <Summary label="Server VPS" value={String(servers.length)} onClick={() => navigate('vps')} />
          <Summary label="Record BMKG" value={String(quakes.length)} onClick={() => navigate('gempa')} />
        </div>
      </Card>

      {error && <ErrorBox message={error} />}
      {loading && !crypto && !quakes.length ? <Loading label="Memuat ringkasan" /> : null}

      <Card>
        <SectionTitle title="Modul" subtitle="Pilih halaman. Homepage dibuat ringkas; detail ada di halaman masing-masing." />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {modules.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className="glass-soft min-w-0 p-3 text-left" onClick={() => navigate(item.id)}>
                <Icon className="accent" size={22} />
                <strong className="mt-2 block truncate">{item.label}</strong>
                <span className="muted block truncate text-xs">{item.desc}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <SectionTitle title="Hari ini" subtitle="Ringkasan singkat saja, bukan semua data ditumpuk di homepage." />
        <div className="space-y-2">
          <button className="glass-soft flex w-full items-center justify-between gap-3 p-3 text-left" onClick={() => navigate('calendar')}>
            <span className="min-w-0"><strong className="block truncate">{nextEvent ? nextEvent.title : 'Tidak ada jadwal dekat'}</strong><span className="muted block truncate text-xs">{nextEvent ? formatDateTime(nextEvent.starts_at) : 'Buat event dari Kalender'}</span></span>
            <CalendarDays className="accent shrink-0" size={20} />
          </button>
          <button className="glass-soft flex w-full items-center justify-between gap-3 p-3 text-left" onClick={() => navigate('crypto')}>
            <span className="min-w-0"><strong className="block truncate">{btc ? `${btc.symbol} ${formatUsd(btc.price)}` : 'Crypto belum termuat'}</strong><span className="muted block truncate text-xs">{btc ? `${formatNumber(btc.change_percent_24h)}% • ${timeAgo(btc.fetched_at)}` : 'Buka Crypto untuk refresh'}</span></span>
            <Bitcoin className="accent shrink-0" size={20} />
          </button>
          <button className="glass-soft flex w-full items-center justify-between gap-3 p-3 text-left" onClick={() => navigate('gempa')}>
            <span className="min-w-0"><strong className="block truncate">{latestQuake ? `M${latestQuake.magnitude ?? '?'} ${latestQuake.location}` : 'Gempa belum termuat'}</strong><span className="muted block truncate text-xs">{latestQuake ? `${formatDateTime(latestQuake.occurred_at)} • BMKG` : 'Buka Gempa untuk refresh'}</span></span>
            <Waves className="accent shrink-0" size={20} />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <StatusPill tone={crypto?.errors.length ? 'warning' : 'success'}>Crypto {crypto?.errors.length ? 'sebagian gagal' : 'siap'}</StatusPill>
          <StatusPill tone={quakes.length ? 'success' : 'muted'}>BMKG {quakes.length ? 'cache lokal' : 'belum refresh'}</StatusPill>
          <StatusPill tone={api.isTauri ? 'success' : 'warning'}>{api.isTauri ? 'Android/Tauri' : 'Preview browser'}</StatusPill>
        </div>
      </Card>
    </div>
  );
}

function Summary({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button className="glass-soft min-w-0 p-3 text-left" onClick={onClick}>
      <span className="faint block truncate text-[11px] font-bold uppercase">{label}</span>
      <strong className="mt-1 block text-2xl font-black">{value}</strong>
    </button>
  );
}
