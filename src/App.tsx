import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Bitcoin, Bot, CalendarDays, CheckSquare, Clock3, Home, Info, Menu, Newspaper, NotebookPen, ScrollText, Server, Settings, ShieldAlert, Sparkles, Waves, Wrench, X } from 'lucide-react';
import { api } from './lib/api';
import type { AlarmItem, LocationIntegrityResult, PageId } from './lib/types';
import { startAlarmSound, stopAlarmSound } from './lib/alarmSound';
import { installClientErrorCapture, loadClientErrors, recordBreadcrumb } from './lib/errorLog';
import { expandRecurring } from './lib/utils';
import { Logo } from './components/Logo';
import { ErrorBoundary, Loading } from './components/ui';

const Dashboard = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const VpsPage = lazy(() => import('./pages/Vps').then((module) => ({ default: module.VpsPage })));
const CryptoPage = lazy(() => import('./pages/Crypto').then((module) => ({ default: module.CryptoPage })));
const NewsPage = lazy(() => import('./pages/News').then((module) => ({ default: module.NewsPage })));
const EarthquakePage = lazy(() => import('./pages/Earthquake').then((module) => ({ default: module.EarthquakePage })));
const AiPage = lazy(() => import('./pages/Ai').then((module) => ({ default: module.AiPage })));
const TimePage = lazy(() => import('./pages/Productivity').then((module) => ({ default: module.TimePage })));
const CalendarPage = lazy(() => import('./pages/Productivity').then((module) => ({ default: module.CalendarPage })));
const NotesPage = lazy(() => import('./pages/Productivity').then((module) => ({ default: module.NotesPage })));
const TasksPage = lazy(() => import('./pages/Productivity').then((module) => ({ default: module.TasksPage })));
const NotificationsPage = lazy(() => import('./pages/Productivity').then((module) => ({ default: module.NotificationsPage })));
const UtilitiesPage = lazy(() => import('./pages/Utilities').then((module) => ({ default: module.UtilitiesPage })));
const LogsPage = lazy(() => import('./pages/Logs').then((module) => ({ default: module.LogsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((module) => ({ default: module.SettingsPage })));

const navItems: { id: PageId; label: string; icon: typeof Home }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'vps', label: 'Saku VPS', icon: Server },
  { id: 'crypto', label: 'Crypto', icon: Bitcoin },
  { id: 'news', label: 'Berita', icon: Newspaper },
  { id: 'gempa', label: 'Gempa', icon: Waves },
  { id: 'ai', label: 'AI', icon: Bot },
  { id: 'time', label: 'Waktu', icon: Clock3 },
  { id: 'calendar', label: 'Kalender', icon: CalendarDays },
  { id: 'notes', label: 'Catatan', icon: NotebookPen },
  { id: 'tasks', label: 'Tugas', icon: CheckSquare },
  { id: 'notifications', label: 'Notifikasi', icon: Bell },
  { id: 'utilities', label: 'Utilitas', icon: Wrench },
  { id: 'logs', label: 'Log Error', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'about', label: 'About', icon: Info },
];

const titles: Record<PageId, string> = {
  dashboard: 'Dashboard', vps: 'Saku VPS', crypto: 'Crypto Intelligence', news: 'Berita Finansial', gempa: 'Gempa BMKG', ai: 'AI Assistant', time: 'Waktu & Jam Dunia', calendar: 'Kalender', notes: 'Catatan', tasks: 'Tugas', notifications: 'Notifikasi', utilities: 'Utilitas', logs: 'Log Error', settings: 'Settings', about: 'About NEXORA',
};

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [splash, setSplash] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [previousPage, setPreviousPage] = useState<PageId>('dashboard');
  const [unread, setUnread] = useState(0);
  const [ringingAlarm, setRingingAlarm] = useState<AlarmItem | null>(null);
  const [nativeRinging, setNativeRinging] = useState(false);
  const [nativeAlarmAvailable, setNativeAlarmAvailable] = useState(false);
  const [alarmPin, setAlarmPin] = useState('');
  const [alarmPinError, setAlarmPinError] = useState('');
  const [locationGate, setLocationGate] = useState<LocationIntegrityResult | null>(null);
  const [locationChecking, setLocationChecking] = useState(false);

  useEffect(() => { recordBreadcrumb('app-start', page); return installClientErrorCapture((entry) => { api.setSetting('client_error_logs', JSON.stringify(loadClientErrors())).catch(() => undefined); api.setSetting('last_client_error', JSON.stringify(entry)).catch(() => undefined); }); }, []);

  useEffect(() => {
    api.listSettings().then((entries) => setSettings(Object.fromEntries(entries))).catch(() => undefined).finally(() => setSettingsLoaded(true));
    const timer = setTimeout(() => setSplash(false), 1650);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const theme = settings.theme ?? 'dark';
    const resolved = theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.setProperty('--accent', settings.accent ?? '#FF7900');
  }, [settings.theme, settings.accent]);

  useEffect(() => {
    const refreshUnread = () => api.listNotifications().then((items) => setUnread(items.filter((item) => !item.read).length)).catch(() => undefined);
    refreshUnread();
    const timer = setInterval(refreshUnread, 30000);
    return () => clearInterval(timer);
  }, [page]);

  useEffect(() => {
    const checkReminders = async () => {
      try {
        const [events, tasks] = await Promise.all([api.listEvents(), api.listTasks()]);
        const now = Date.now();
        if (settings.notify_calendar !== 'false') {
          for (const event of events) {
            for (const occurrence of expandRecurring(event.starts_at, event.recurrence, 12)) {
              const reminderAt = occurrence.getTime() - event.reminder_minutes * 60000;
              if (reminderAt <= now && occurrence.getTime() >= now - 3600000) {
                await api.createNotification('calendar', `Reminder: ${event.title}`, `Mulai ${occurrence.toLocaleString('id-ID')}`, 'NEXORA Calendar', `${event.id}:${occurrence.toISOString()}`);
              }
            }
          }
        }
        if (settings.notify_tasks !== 'false') {
          for (const task of tasks.filter((item) => !item.completed && item.due_at)) {
            const due = new Date(task.due_at!).getTime();
            const reminderAt = due - task.reminder_minutes * 60000;
            if (reminderAt <= now && due >= now - 3600000) await api.createNotification('task', `Tugas: ${task.title}`, `Tenggat ${new Date(due).toLocaleString('id-ID')}`, 'NEXORA Tasks', `${task.id}:${task.due_at}`);
          }
        }
      } catch { /* reminders are best-effort while app is alive */ }
    };
    checkReminders();
    const timer = setInterval(checkReminders, 60000);
    return () => clearInterval(timer);
  }, [settings.notify_calendar, settings.notify_tasks]);

  useEffect(() => {
    api.syncNativeAlarms().then((status) => setNativeAlarmAvailable(status.available)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!api.isTauri) return;
    let cancelled = false;
    const checkLocationGate = async () => {
      setLocationChecking(true);
      try {
        const result = await api.locationIntegrity();
        if (!cancelled) setLocationGate(result);
      } catch {
        if (!cancelled) setLocationGate(null);
      } finally {
        if (!cancelled) setLocationChecking(false);
      }
    };
    checkLocationGate();
    const onVisible = () => { if (document.visibilityState === 'visible') checkLocationGate(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, []);

  useEffect(() => {
    const checkAlarms = async () => {
      if (ringingAlarm) return;
      try {
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const native = await api.ringingAlarm().catch(() => null);
        if (native) {
          setRingingAlarm(native);
          setNativeRinging(true);
          setAlarmPin('');
          setAlarmPinError('');
          await api.createNotification('alarm', `Alarm: ${native.label}`, `Alarm ${native.time} berbunyi`, 'NEXORA Alarm', `${native.id}:${today}`);
          return;
        }
        if (nativeAlarmAvailable) return;
        const alarms = await api.listAlarms();
        const nowMinutes = now.getHours() * 60 + now.getMinutes();
        const due = alarms.find((alarm) => {
          if (!alarm.enabled || alarm.last_fired_date === today) return false;
          const repeatOk = alarm.repeat_days === 'daily' || alarm.repeat_days.split(',').map((value) => Number(value.trim())).includes(now.getDay());
          if (!repeatOk) return false;
          const [hour, minute] = alarm.time.split(':').map(Number);
          const diff = nowMinutes - (hour * 60 + minute);
          return diff >= 0 && diff <= 5;
        });
        if (due) {
          setRingingAlarm(due);
          setNativeRinging(false);
          setAlarmPin('');
          setAlarmPinError('');
          startAlarmSound(due.sound);
          await api.createNotification('alarm', `Alarm: ${due.label}`, `Alarm ${due.time} berbunyi`, 'NEXORA Alarm', `${due.id}:${today}`);
        }
      } catch { /* alarm checker is best-effort while app is alive */ }
    };
    checkAlarms();
    const timer = setInterval(checkAlarms, 1000);
    return () => clearInterval(timer);
  }, [ringingAlarm, nativeAlarmAvailable]);

  const stopRingingAlarm = async () => {
    if (!ringingAlarm) return;
    const valid = await api.verifyAlarmPin(alarmPin).catch(() => false);
    if (!valid) { setAlarmPinError('PIN salah. Alarm tetap berbunyi.'); return; }
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await api.markAlarmFired(ringingAlarm.id, today).catch(() => undefined);
    stopAlarmSound();
    if (nativeRinging) await api.stopNativeAlarm().catch(() => undefined);
    else await api.syncNativeAlarms().catch(() => undefined);
    setNativeRinging(false);
    setRingingAlarm(null);
    setAlarmPin('');
    setAlarmPinError('');
  };

  const navigate = (next: PageId) => {
    if (next === page) { setMenuOpen(false); return; }
    recordBreadcrumb('navigate', `${page} -> ${next}`);
    if (next === 'notifications') setPreviousPage(page);
    setPage(next); setMenuOpen(false); window.scrollTo({ top: 0 });
  };
  const toggleNotifications = () => {
    if (page === 'notifications') navigate(previousPage === 'notifications' ? 'dashboard' : previousPage);
    else navigate('notifications');
  };
  const showOnboarding = settingsLoaded && settings.onboarding_done !== 'true';
  const locationBlocked = Boolean(locationGate && (locationGate.is_mock || locationGate.status === 'mock_detected' || locationGate.status === 'permission_missing' || locationGate.status === 'permission_requested'));
  const recheckLocationGate = async () => {
    setLocationChecking(true);
    try { setLocationGate(await api.locationIntegrity()); } catch { setLocationGate(null); } finally { setLocationChecking(false); }
  };
  const primaryNav = useMemo(() => navItems.slice(0, 4), []);

  if (splash) {
    return (
      <div className="splash-screen grid min-h-screen place-items-center px-6">
        <motion.div initial={{ opacity: 0, scale: .94, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: .45 }} className="text-center">
          <div className="splash-orbit mx-auto"><span className="splash-ring splash-ring-a" /><span className="splash-ring splash-ring-b" /><span className="splash-node splash-node-a" /><span className="splash-node splash-node-b" /><Logo size={118} /></div>
          <h1 className="mt-5 text-5xl font-black tracking-tight">NEXORA</h1>
          <p className="brand-signature mt-2">Faza X Maulana</p>
          <p className="muted mx-auto mt-3 max-w-sm text-sm leading-6">Personal Command Center untuk Saku VPS, HP ini, crypto, gempa BMKG, jadwal, catatan, tugas, dan utilitas harian.</p>
          <div className="splash-progress mx-auto mt-6"><span /></div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-[var(--border)] bg-[rgba(8,11,18,.72)] p-4 backdrop-blur-xl lg:block">
        <button className="flex items-center gap-3" onClick={() => navigate('dashboard')}><Logo size={48} /><span className="text-left"><strong className="block text-xl">NEXORA</strong><span className="muted text-xs">Faza X Maulana • Personal Command Center</span></span></button>
        <nav className="mt-6 space-y-1">{navItems.map((item) => <NavButton key={item.id} item={item} active={page === item.id} unread={item.id === 'notifications' ? unread : 0} onClick={() => navigate(item.id)} />)}</nav>
      </aside>

      <header className="safe-top sticky top-0 z-20 border-b border-[var(--border)] bg-[rgba(8,11,18,.72)] px-4 pb-3 backdrop-blur-xl lg:ml-72">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <button className="flex items-center gap-3 lg:hidden" onClick={() => navigate('dashboard')}><Logo size={42} /><span className="text-left"><strong className="block">NEXORA</strong><span className="muted text-xs">{titles[page]}</span></span></button>
          <div className="hidden lg:block"><h1 className="text-xl font-black">{titles[page]}</h1><p className="muted text-sm">Offline-first • provider data berlabel sumber dan waktu</p></div>
          <div className="flex items-center gap-2">
            <button className={`btn relative !px-3 ${page === 'notifications' ? '!border-[var(--accent)] !bg-[rgba(255,121,0,.16)]' : ''}`} onClick={toggleNotifications} aria-label={page === 'notifications' ? 'Tutup notifikasi' : 'Buka notifikasi'} aria-pressed={page === 'notifications'}><Bell size={18} />{unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-black text-black">{unread}</span>}</button>
            <button className="btn !px-3 lg:hidden" onClick={() => setMenuOpen(true)}><Menu size={18} /></button>
          </div>
        </div>
      </header>

      <main className="safe-bottom mx-auto w-full min-w-0 max-w-6xl overflow-x-hidden px-3 py-4 sm:px-4 lg:ml-72 lg:pb-8">
        <motion.div key={page} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .12 }}>
            <ErrorBoundary>
              <Suspense fallback={<div className="glass p-5"><Loading label="Memuat modul" /></div>}>
                {page === 'dashboard' && <Dashboard navigate={navigate} settings={settings} />}
                {page === 'vps' && <VpsPage />}
                {page === 'crypto' && <CryptoPage />}
                {page === 'news' && <NewsPage />}
                {page === 'gempa' && <EarthquakePage />}
                {page === 'ai' && <AiPage />}
                {page === 'time' && <TimePage />}
                {page === 'calendar' && <CalendarPage />}
                {page === 'notes' && <NotesPage />}
                {page === 'tasks' && <TasksPage />}
                {page === 'notifications' && <NotificationsPage />}
                {page === 'utilities' && <UtilitiesPage />}
                {page === 'logs' && <LogsPage />}
                {(page === 'settings' || page === 'about') && <SettingsPage settings={settings} onSettingsChange={setSettings} onNavigateDashboard={() => navigate('dashboard')} />}
              </Suspense>
            </ErrorBoundary>
        </motion.div>
      </main>

      <nav className="bottom-nav fixed inset-x-3 z-30 grid grid-cols-5 rounded-3xl border border-[var(--border)] bg-[rgba(13,17,27,.92)] p-2 shadow-2xl backdrop-blur-xl lg:hidden">
        {primaryNav.map((item) => <BottomButton key={item.id} item={item} active={page === item.id} onClick={() => navigate(item.id)} />)}
        <button className="flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11px] font-bold text-[var(--muted)]" onClick={() => setMenuOpen(true)}><Menu size={20} /><span className="max-w-full truncate">Lainnya</span></button>
      </nav>

      <button className="fab-safe btn btn-primary fixed right-4 z-30 !rounded-full !p-4 shadow-neon lg:bottom-6" onClick={() => setMenuOpen(true)} aria-label="Aksi cepat"><Sparkles size={20} /></button>

      <AnimatePresence>
        {menuOpen && <motion.div className="fixed inset-0 z-40 overflow-y-auto bg-black/55 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenuOpen(false)}>
          <motion.div className="glass mx-auto mt-10 max-h-[calc(100dvh-6rem)] w-full max-w-md overflow-y-auto p-4" initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }} onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between"><strong>Semua Modul</strong><button className="btn !px-2" onClick={() => setMenuOpen(false)}><X size={16} /></button></div>
            <div className="grid grid-cols-2 gap-2">{navItems.map((item) => <NavButton key={item.id} item={item} active={page === item.id} unread={item.id === 'notifications' ? unread : 0} onClick={() => navigate(item.id)} />)}</div>
          </motion.div>
        </motion.div>}
      </AnimatePresence>

      {locationBlocked && locationGate && <div className="fixed inset-0 z-[55] grid place-items-center bg-black/85 p-4"><div className="glass w-full max-w-md p-6 text-center"><ShieldAlert className="mx-auto text-[var(--error)]" size={44} /><h2 className="mt-3 text-3xl font-black">{locationGate.is_mock || locationGate.status === 'mock_detected' ? 'Fake GPS terdeteksi' : 'Verifikasi lokasi dibutuhkan'}</h2><p className="muted mt-2 text-sm leading-6">{locationGate.is_mock || locationGate.status === 'mock_detected' ? 'NEXORA menolak dibuka selama Android menandai lokasi sebagai mock/fake GPS. Matikan aplikasi fake GPS atau mock location, lalu cek lagi.' : 'NEXORA perlu izin lokasi untuk memeriksa fake GPS saat aplikasi dibuka. Izinkan lokasi, lalu cek lagi.'}</p><div className="glass-soft mt-4 p-3 text-left text-sm"><p><strong>Status:</strong> {locationGate.status}</p><p className="muted mt-1">{locationGate.message}</p>{locationGate.provider && <p className="muted mt-1">Provider: {locationGate.provider}{locationGate.fresh ? ' • lokasi segar' : ' • lokasi terakhir'}{typeof locationGate.age_seconds === 'number' ? ` • umur ${locationGate.age_seconds} detik` : ''}</p>}{Boolean(locationGate.mock_apps?.length) && <p className="muted mt-1">Aplikasi mock terdeteksi: {locationGate.mock_apps!.slice(0, 3).join(', ')}</p>}</div><div className="mt-4 grid gap-2"><button className="btn btn-primary w-full" disabled={locationChecking} onClick={recheckLocationGate}>{locationChecking ? 'Memeriksa…' : 'Cek lagi'}</button><button className="btn w-full" onClick={() => api.exitApp()}>Keluar</button></div></div></div>}

      {ringingAlarm && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/80 p-4"><div className="glass w-full max-w-md p-6 text-center"><p className="text-sm font-bold uppercase tracking-wide text-[var(--accent-3)]">Alarm berbunyi</p><h2 className="mt-2 text-3xl font-black">{ringingAlarm.label}</h2><p className="muted mt-1">{ringingAlarm.time} • suara {ringingAlarm.sound}</p><p className="muted mt-3 text-sm">Alarm hanya bisa dimatikan dengan PIN. Tombol berhenti tidak aktif sebelum PIN benar.</p><input className="input mt-4 text-center text-2xl tracking-[.35em]" inputMode="numeric" type="password" value={alarmPin} onChange={(event) => setAlarmPin(event.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="PIN" autoFocus />{alarmPinError && <p className="mt-2 text-sm text-[var(--error)]">{alarmPinError}</p>}<button className="btn btn-primary mt-4 w-full" disabled={alarmPin.length < 4} onClick={stopRingingAlarm}>Matikan dengan PIN</button></div></div>}

      {showOnboarding && <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4"><div className="glass max-w-lg p-6 text-center"><Logo size={88} /><h2 className="mt-4 text-3xl font-black">Selamat datang di NEXORA</h2><p className="muted mt-2">Satu command center untuk VPS, crypto, gempa BMKG, jadwal, catatan, tugas, dan utilitas. Data lokal bekerja offline; data provider selalu berlabel sumber dan waktu.</p><div className="mt-5 grid gap-2 text-left text-sm"><p className="glass-soft p-3">SSH memakai verifikasi host key dan vault terenkripsi untuk secret tersimpan.</p><p className="glass-soft p-3">Crypto hanya informasi pasar, bukan custody atau trading.</p><p className="glass-soft p-3">Gempa bersumber dari BMKG dan bukan jaminan peringatan dini.</p></div><button className="btn btn-primary mt-5 w-full" onClick={async () => { await api.setSetting('onboarding_done', 'true'); setSettings({ ...settings, onboarding_done: 'true' }); }}>Mulai</button></div></div>}
    </div>
  );
}

function NavButton({ item, active, unread, onClick }: { item: { id: PageId; label: string; icon: typeof Home }; active: boolean; unread: number; onClick: () => void }) {
  const Icon = item.icon;
  return <button className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-bold ${active ? 'bg-[rgba(255,121,0,.16)] text-[var(--accent-3)]' : 'text-[var(--muted)] hover:bg-[var(--surface-2)]'}`} onClick={onClick}><Icon size={19} /><span className="flex-1">{item.label}</span>{unread > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs text-black">{unread}</span>}</button>;
}

function BottomButton({ item, active, onClick }: { item: { id: PageId; label: string; icon: typeof Home }; active: boolean; onClick: () => void }) {
  const Icon = item.icon;
  return <button className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11px] font-bold ${active ? 'bg-[rgba(255,121,0,.16)] text-[var(--accent-3)]' : 'text-[var(--muted)]'}`} onClick={onClick}><Icon size={20} /><span className="max-w-full truncate">{item.label}</span></button>;
}
