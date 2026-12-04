import { useEffect, useState } from 'react';
import { Bell, Download, Upload } from 'lucide-react';
import { api } from '../lib/api';
import type { AppInfo, BackupInfo, StorageInfo } from '../lib/types';
import { bytesLabel } from '../lib/utils';
import { Logo } from '../components/Logo';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';
import { clearClientError, loadClientError } from '../lib/errorLog';

export function SettingsPage({ settings, onSettingsChange, onNavigateDashboard }: { settings: Record<string, string>; onSettingsChange: (next: Record<string, string>) => void; onNavigateDashboard: () => void }) {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [importPath, setImportPath] = useState('');
  const [panicLog, setPanicLog] = useState<string | null>(null);
  const clientError = loadClientError() ?? (settings.last_client_error ? (() => { try { return JSON.parse(settings.last_client_error); } catch { return null; } })() : null);

  const loadBackups = async () => setBackups(await api.listEncryptedBackups());
  useEffect(() => { Promise.all([api.storageInfo(), api.appInfo(), api.listEncryptedBackups(), api.lastPanicLog().catch(() => null)]).then(([storageData, infoData, backupData, panicData]) => { setStorage(storageData); setInfo(infoData); setBackups(backupData); setPanicLog(panicData); if (backupData[0]) setImportPath(backupData[0].path); }).catch((err) => setError(String(err))); }, []);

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
        <SectionTitle title="Encrypted Full Backup" subtitle="Export database SQLite penuh termasuk catatan, tugas, kalender, riwayat gempa, dan vault terenkripsi ke arsip .nexora berpassword. Import memerlukan restart aplikasi." />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Password backup"><input className="input" type="password" value={backupPassword} onChange={(e) => setBackupPassword(e.target.value)} placeholder="Minimal 8 karakter" /></Field>
          <Field label="Path .nexora untuk import"><input className="input font-mono" value={importPath} onChange={(e) => setImportPath(e.target.value)} placeholder="/data/.../backups/nexora-....nexora" /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={async () => { try { const result = await api.exportEncryptedBackup(backupPassword); setSuccess(`${result.message} Path: ${result.path}`); setImportPath(result.path); await loadBackups(); } catch (err) { setError(String(err)); } }}><Download size={16} /> Export backup</button>
          <button className="btn" onClick={async () => { try { if (!window.confirm('Import backup ini? Database saat ini akan disalin sebagai pengaman, lalu diganti. Aplikasi harus dibuka ulang setelah import.')) return; const result = await api.importEncryptedBackup(importPath, backupPassword); setSuccess(result.message); } catch (err) { setError(String(err)); } }}><Upload size={16} /> Import backup</button>
        </div>
        <div className="mt-4 space-y-2">{backups.map((backup) => <button key={backup.path} className="glass-soft block w-full p-3 text-left" onClick={() => setImportPath(backup.path)}><strong>{backup.path.split('/').pop()}</strong><span className="muted block break-all text-xs">{backup.path} • {bytesLabel(backup.bytes)}</span></button>)}{!backups.length && <p className="muted text-sm">Belum ada backup .nexora di folder backup aplikasi.</p>}</div>
        <p className="muted mt-3 text-sm">Biometric unlock memakai Android Keystore di Saku VPS: kunci vault dibungkus key Keystore yang wajib autentikasi biometrik kuat. Passphrase Argon2id + AES-256-GCM tetap menjadi cadangan bila biometrik berubah atau tidak tersedia.</p>
      </Card>

      <Card>
        <SectionTitle title="Storage" subtitle="SQLite lokal dan integrity check." />
        {storage ? <div className="grid gap-3 md:grid-cols-3"><Metric label="Database" value={storage.database_path} /><Metric label="Ukuran" value={bytesLabel(storage.database_bytes)} /><Metric label="Integrity" value={storage.integrity} />{storage.counts.map(([name, count]) => <Metric key={name} label={name} value={String(count)} />)}</div> : <p className="muted">Memuat storage…</p>}
      </Card>

      <Card>
        <SectionTitle title="Log Error Terakhir" subtitle="Error tampilan dan panic Rust terakhir disimpan lokal supaya bisa disalin setelah aplikasi dibuka lagi. Log ini tidak berisi API key atau password." />
        {clientError ? <div className="glass-soft p-3"><p className="text-sm font-bold">{new Date(clientError.at).toLocaleString('id-ID')} • {clientError.page}</p><pre className="mt-2 whitespace-pre-wrap break-words text-xs [overflow-wrap:anywhere]">{clientError.message}{clientError.stack ? `\n${clientError.stack}` : ''}</pre><div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={() => navigator.clipboard?.writeText(JSON.stringify(clientError, null, 2))}>Salin log error</button><button className="btn" onClick={async () => { clearClientError(); await update('client_error_logs', '[]'); await update('last_client_error', ''); await api.clearPanicLog().catch(() => undefined); setPanicLog(null); setSuccess('Log error dibersihkan.'); }}>Bersihkan</button></div></div> : <p className="muted text-sm">Belum ada error tampilan tersimpan.</p>}
        {panicLog && <div className="glass-soft mt-3 p-3"><p className="text-sm font-bold">Panic Rust terakhir</p><pre className="mt-2 whitespace-pre-wrap break-words text-xs [overflow-wrap:anywhere]">{panicLog}</pre><button className="btn mt-3" onClick={() => navigator.clipboard?.writeText(panicLog)}>Salin panic log</button></div>}
      </Card>

      <Card>
        <SectionTitle title="Exit Tools" subtitle="Keluar dari aplikasi secara bersih. Data SQLite lokal tetap tersimpan." />
        <button className="btn btn-primary" onClick={async () => { if (window.confirm('Keluar dari NEXORA sekarang?')) await api.exitApp(); }}>Keluar aplikasi</button>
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
