import { useEffect, useState } from 'react';
import { Bell, Download, Upload } from 'lucide-react';
import { api } from '../lib/api';
import type { AppInfo, StorageInfo } from '../lib/types';
import { bytesLabel } from '../lib/utils';
import { Logo } from '../components/Logo';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function SettingsPage({ settings, onSettingsChange, onNavigateDashboard }: { settings: Record<string, string>; onSettingsChange: (next: Record<string, string>) => void; onNavigateDashboard: () => void }) {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => { Promise.all([api.storageInfo(), api.appInfo()]).then(([storageData, infoData]) => { setStorage(storageData); setInfo(infoData); }).catch((err) => setError(String(err))); }, []);

  const update = async (key: string, value: string) => {
    const next = { ...settings, [key]: value };
    onSettingsChange(next);
    await api.setSetting(key, value);
  };

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'nexora-settings.json'; link.click();
    URL.revokeObjectURL(url);
  };

  const importSettings = async (file: File) => {
    const parsed = JSON.parse(await file.text()) as Record<string, string>;
    for (const [key, value] of Object.entries(parsed)) await api.setSetting(key, String(value));
    onSettingsChange(parsed);
    setSuccess('Settings diimpor.');
  };

  const requestOsNotification = async () => {
    try {
      const plugin = await import('@tauri-apps/plugin-notification');
      let granted = await plugin.isPermissionGranted();
      if (!granted) granted = (await plugin.requestPermission()) === 'granted';
      if (granted) {
        plugin.sendNotification({ title: 'NEXORA', body: 'Notifikasi OS aktif untuk pengingat saat aplikasi dapat berjalan.' });
        await update('os_notifications', 'true');
        setSuccess('Izin notifikasi OS diberikan.');
      } else setError('Izin notifikasi OS ditolak.');
    } catch (err) { setError(`Notifikasi OS tidak tersedia di runtime ini: ${String(err)}`); }
  };

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Settings & Personalization" subtitle="Tema, aksen, refresh, notifikasi, BMKG, storage, dan export/import." />
        {error && <ErrorBox message={error} />}{success && <SuccessBox message={success} />}
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Tema"><select className="input" value={settings.theme ?? 'dark'} onChange={(e) => update('theme', e.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></Field>
          <Field label="Aksen neon orange"><select className="input" value={settings.accent ?? '#FF7900'} onChange={(e) => update('accent', e.target.value)}><option value="#FF7900">Neon Orange</option><option value="#FF951E">Amber Orange</option><option value="#FFB347">Soft Orange</option><option value="#FF5C70">Signal Red</option><option value="#55A8FF">Info Blue</option></select></Field>
          <Field label="Interval refresh provider (menit)"><input className="input" type="number" min={1} value={settings.refresh_minutes ?? '5'} onChange={(e) => update('refresh_minutes', e.target.value)} /></Field>
          <Field label="Kode BMKG adm4"><input className="input" value={settings.bmkg_adm4 ?? ''} onChange={(e) => update('bmkg_adm4', e.target.value)} placeholder="Contoh kode wilayah BMKG" /></Field>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Toggle label="Notifikasi gempa BMKG" checked={settings.notify_earthquake !== 'false'} onChange={(checked) => update('notify_earthquake', String(checked))} />
          <Toggle label="Notifikasi alert crypto" checked={settings.notify_crypto !== 'false'} onChange={(checked) => update('notify_crypto', String(checked))} />
          <Toggle label="Reminder kalender" checked={settings.notify_calendar !== 'false'} onChange={(checked) => update('notify_calendar', String(checked))} />
          <Toggle label="Reminder tugas" checked={settings.notify_tasks !== 'false'} onChange={(checked) => update('notify_tasks', String(checked))} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn" onClick={onNavigateDashboard}>Atur dashboard</button>
          <button className="btn" onClick={requestOsNotification}><Bell size={16} /> Aktifkan notifikasi OS</button>
          <button className="btn" onClick={exportSettings}><Download size={16} /> Export settings</button>
          <label className="btn"><Upload size={16} /> Import settings<input className="hidden" type="file" accept="application/json" onChange={(e) => { const file = e.target.files?.[0]; if (file) importSettings(file).catch((err) => setError(String(err))); }} /></label>
        </div>
        <p className="muted mt-3 text-sm">Reminder exact saat aplikasi dibunuh Android/HyperOS harus dibuktikan di POCO M6; pusat notifikasi lokal tetap mencatat reminder yang terdeteksi saat aplikasi berjalan.</p>
      </Card>

      <Card>
        <SectionTitle title="Storage" subtitle="SQLite lokal dan integrity check." />
        {storage ? <div className="grid gap-3 md:grid-cols-3"><Metric label="Database" value={storage.database_path} /><Metric label="Ukuran" value={bytesLabel(storage.database_bytes)} /><Metric label="Integrity" value={storage.integrity} />{storage.counts.map(([name, count]) => <Metric key={name} label={name} value={String(count)} />)}</div> : <p className="muted">Memuat storage…</p>}
      </Card>

      <Card>
        <div className="flex items-center gap-4"><Logo size={64} /><div><h2 className="text-2xl font-black">NEXORA</h2><p className="brand-signature mt-1 text-sm">Faza X Maulana</p><p className="muted">{info?.tagline ?? 'Your Personal Digital Command Center'}</p><p className="faint text-sm">Versi {info?.version ?? '0.1.1'} • {api.isTauri ? 'Tauri Android runtime' : 'Browser preview'}</p></div></div>
        <div className="mt-4 flex flex-wrap gap-2"><StatusPill tone="info">Rust core</StatusPill><StatusPill tone="info">SQLite offline-first</StatusPill><StatusPill tone="success">BMKG credited</StatusPill><StatusPill tone="warning">Device test required</StatusPill></div>
        <p className="muted mt-4 text-sm">NEXORA adalah Personal Command Center dari Faza X Maulana untuk mengelola Saku VPS dan HP ini, memantau crypto dan gempa BMKG, mengatur jadwal/catatan/tugas, serta memakai utilitas harian. Crypto hanya informasi pasar; VPS memakai SSH nyata dengan verifikasi host key; mode HP lokal berjalan dalam sandbox aplikasi, bukan root.</p>
      </Card>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="glass-soft flex items-center justify-between p-3"><span className="font-semibold">{label}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 break-words font-extrabold">{value}</p></div>;
}
