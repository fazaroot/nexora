import { useEffect, useMemo, useState } from 'react';
import { ClipboardCopy, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { MAX_BREADCRUMBS, MAX_CLIENT_ERROR_LOGS, clearBreadcrumbs, clearClientErrors, formatClientErrors, loadBreadcrumbs, loadClientErrors, normalizeClientErrors, saveClientErrors, type Breadcrumb, type ClientErrorLog } from '../lib/errorLog';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function LogsPage() {
  const [entries, setEntries] = useState<ClientErrorLog[]>([]);
  const [panicLog, setPanicLog] = useState<string | null>(null);
  const [androidCrashLog, setAndroidCrashLog] = useState<string | null>(null);
  const [androidExitLog, setAndroidExitLog] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const persist = async (next: ClientErrorLog[]) => {
    const saved = saveClientErrors(next);
    setEntries(saved);
    await api.setSetting('client_error_logs', JSON.stringify(saved)).catch(() => undefined);
    await api.setSetting('last_client_error', saved[0] ? JSON.stringify(saved[0]) : '').catch(() => undefined);
  };

  const load = async () => {
    setError('');
    const [settingsEntries, panic, androidCrash, androidExit] = await Promise.all([
      api.listSettings().then((items) => Object.fromEntries(items)).catch(() => ({} as Record<string, string>)),
      api.lastPanicLog().catch(() => null),
      api.lastAndroidCrashLog().catch(() => null),
      api.lastAndroidExitLog().catch(() => null),
    ]);
    const merged = normalizeClientErrors([...loadClientErrors(), ...normalizeClientErrors(settingsEntries.client_error_logs ?? '[]'), ...normalizeClientErrors(settingsEntries.last_client_error ?? '[]')]);
    setEntries(merged);
    setPanicLog(panic);
    setAndroidCrashLog(androidCrash);
    setAndroidExitLog(androidExit);
    setBreadcrumbs(loadBreadcrumbs());
    saveClientErrors(merged);
  };

  useEffect(() => { load().catch((err) => setError(String(err))); }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => `${entry.source} ${entry.page} ${entry.message} ${entry.stack ?? ''}`.toLowerCase().includes(needle));
  }, [entries, query]);

  const clearAll = async () => {
    clearClientErrors();
    clearBreadcrumbs();
    setEntries([]);
    setPanicLog(null);
    setAndroidCrashLog(null);
    setAndroidExitLog(null);
    setBreadcrumbs([]);
    setConfirmClear(false);
    await api.setSetting('client_error_logs', '[]').catch(() => undefined);
    await api.setSetting('last_client_error', '').catch(() => undefined);
    await api.clearPanicLog().catch(() => undefined);
    await api.clearAndroidCrashLog().catch(() => undefined);
    await api.clearAndroidExitLog().catch(() => undefined);
    setSuccess('Semua log error dibersihkan.');
  };

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard?.writeText(text);
    setSuccess(`${label} disalin.`);
  };

  return (
    <div className="grid gap-4">
      <Card>
        <SectionTitle title="Log Error" subtitle={`Error tampilan, promise rejection, console error, panic Rust, crash Android, riwayat keluar proses Android, dan jejak navigasi disimpan lokal. Entri client maksimal ${MAX_CLIENT_ERROR_LOGS}, jejak maksimal ${MAX_BREADCRUMBS}; semua bisa disalin atau dibersihkan.`} action={<StatusPill tone={entries.length || panicLog || androidCrashLog || androidExitLog ? 'warning' : 'success'}>{entries.length} log client</StatusPill>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Entri tersimpan</p><p className="mt-1 text-2xl font-black">{entries.length}/{MAX_CLIENT_ERROR_LOGS}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Error terakhir</p><p className="mt-1 font-extrabold">{entries[0] ? new Date(entries[0].at).toLocaleString('id-ID') : 'Belum ada'}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Panic Rust</p><p className="mt-1 font-extrabold">{panicLog ? 'Ada' : 'Tidak ada'}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Crash Android</p><p className="mt-1 font-extrabold">{androidCrashLog ? 'Ada' : 'Tidak ada'}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Jejak navigasi</p><p className="mt-1 font-extrabold">{breadcrumbs.length}/{MAX_BREADCRUMBS}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Riwayat keluar Android</p><p className="mt-1 font-extrabold">{androidExitLog ? 'Ada' : 'Tidak ada'}</p></div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <Field label="Cari log"><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="bitcoin, crypto, render, panic..." /></Field>
          <div className="flex flex-wrap items-end gap-2">
            <button className="btn" onClick={() => load().catch((err) => setError(String(err)))}><RefreshCw size={16} /> Refresh</button>
            <button className="btn" disabled={!entries.length && !panicLog && !androidCrashLog && !androidExitLog && !breadcrumbs.length} onClick={() => copyText(formatClientErrors(entries, panicLog, androidCrashLog, breadcrumbs, androidExitLog), 'Semua log')}><ClipboardCopy size={16} /> Salin semua</button>
            {!confirmClear ? <button className="btn" disabled={!entries.length && !panicLog && !androidCrashLog && !androidExitLog && !breadcrumbs.length} onClick={() => setConfirmClear(true)}><Trash2 size={16} /> Clear log</button> : <button className="btn btn-primary" onClick={clearAll}>Yakin clear semua</button>}
          </div>
        </div>
        <p className="muted mt-3 text-sm">Catatan jujur: crash Java/Kotlin, panic Rust, dan riwayat keluar proses dari Android dicatat ke file lokal. Untuk crash native/ANR, Android dapat menyediakan trace tambahan; bila trace tidak tersedia, alasan keluar dan jejak navigasi tetap menunjukkan pola terakhir sebelum aplikasi tertutup.</p>
      </Card>

      {panicLog && <Card><SectionTitle title="Panic Rust" subtitle="Log panic dibatasi ukuran file lokal dan ikut dibersihkan saat Clear log ditekan." /><pre className="glass-soft whitespace-pre-wrap break-words p-3 text-xs [overflow-wrap:anywhere]">{panicLog}</pre><button className="btn mt-3" onClick={() => copyText(panicLog, 'Panic log')}>Salin panic log</button></Card>}

      {androidCrashLog && <Card><SectionTitle title="Crash Android" subtitle="Stack trace exception Android terakhir yang sempat ditulis sebelum proses berhenti." /><pre className="glass-soft whitespace-pre-wrap break-words p-3 text-xs [overflow-wrap:anywhere]">{androidCrashLog}</pre><button className="btn mt-3" onClick={() => copyText(androidCrashLog, 'Crash Android')}>Salin crash Android</button></Card>}

      {androidExitLog && <Card><SectionTitle title="Riwayat Keluar Android" subtitle="Alasan proses NEXORA berhenti menurut Android, dicatat saat aplikasi dibuka lagi. Ini menangkap crash native, ANR, sinyal, dan pembunuhan proses yang tidak sempat menulis log JavaScript." /><pre className="glass-soft whitespace-pre-wrap break-words p-3 text-xs [overflow-wrap:anywhere]">{androidExitLog}</pre><button className="btn mt-3" onClick={() => copyText(androidExitLog, 'Riwayat keluar Android')}>Salin riwayat keluar</button></Card>}

      {breadcrumbs.length > 0 && <Card><SectionTitle title="Jejak Terakhir" subtitle="Urutan aksi terakhir sebelum aplikasi tertutup, dari yang paling lama ke paling baru." /><div className="grid gap-2">{[...breadcrumbs].reverse().map((crumb, index) => <div key={`${crumb.at}-${index}`} className="glass-soft p-3"><p className="text-sm font-bold">{new Date(crumb.at).toLocaleString('id-ID')}</p><p className="muted break-words text-sm [overflow-wrap:anywhere]">{crumb.event}{crumb.detail ? ` • ${crumb.detail}` : ''}</p></div>)}</div><button className="btn mt-3" onClick={() => copyText(formatClientErrors([], null, null, breadcrumbs), 'Jejak terakhir')}>Salin jejak</button></Card>}

      {filtered.length ? filtered.map((entry) => (
        <Card key={entry.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-black">{new Date(entry.at).toLocaleString('id-ID')}</p><p className="muted break-words text-sm [overflow-wrap:anywhere]">{entry.page} • {entry.source}{entry.count ? ` • ${entry.count}x` : ''}</p></div>
            <StatusPill tone="error">error</StatusPill>
          </div>
          <pre className="glass-soft mt-3 whitespace-pre-wrap break-words p-3 text-sm [overflow-wrap:anywhere]">{entry.message}</pre>
          {entry.stack && <details className="mt-3"><summary className="cursor-pointer text-sm font-bold">Stack trace</summary><pre className="glass-soft mt-2 whitespace-pre-wrap break-words p-3 text-xs [overflow-wrap:anywhere]">{entry.stack}</pre></details>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn" onClick={() => copyText(formatClientErrors([entry]), 'Log ini')}>Salin log ini</button>
            <button className="btn" onClick={() => persist(entries.filter((item) => item.id !== entry.id))}>Hapus log ini</button>
          </div>
        </Card>
      )) : <Card><p className="muted text-sm">{entries.length ? 'Tidak ada log yang cocok dengan pencarian.' : 'Belum ada log error tersimpan. Setelah error terjadi, buka halaman ini lagi untuk menyalin penyebabnya.'}</p></Card>}
    </div>
  );
}
