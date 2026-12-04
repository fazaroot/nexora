import { useEffect, useMemo, useState } from 'react';
import { ClipboardCopy, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { MAX_CLIENT_ERROR_LOGS, clearClientErrors, formatClientErrors, loadClientErrors, normalizeClientErrors, saveClientErrors, type ClientErrorLog } from '../lib/errorLog';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function LogsPage() {
  const [entries, setEntries] = useState<ClientErrorLog[]>([]);
  const [panicLog, setPanicLog] = useState<string | null>(null);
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
    const [settingsEntries, panic] = await Promise.all([
      api.listSettings().then((items) => Object.fromEntries(items)).catch(() => ({} as Record<string, string>)),
      api.lastPanicLog().catch(() => null),
    ]);
    const merged = normalizeClientErrors([...loadClientErrors(), ...normalizeClientErrors(settingsEntries.client_error_logs ?? '[]'), ...normalizeClientErrors(settingsEntries.last_client_error ?? '[]')]);
    setEntries(merged);
    setPanicLog(panic);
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
    setEntries([]);
    setPanicLog(null);
    setConfirmClear(false);
    await api.setSetting('client_error_logs', '[]').catch(() => undefined);
    await api.setSetting('last_client_error', '').catch(() => undefined);
    await api.clearPanicLog().catch(() => undefined);
    setSuccess('Semua log error dibersihkan.');
  };

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard?.writeText(text);
    setSuccess(`${label} disalin.`);
  };

  return (
    <div className="grid gap-4">
      <Card>
        <SectionTitle title="Log Error" subtitle={`Error tampilan, promise rejection, console error, dan panic Rust disimpan lokal maksimal ${MAX_CLIENT_ERROR_LOGS} entri client. Log bisa disalin atau dibersihkan supaya tidak menumpuk.`} action={<StatusPill tone={entries.length || panicLog ? 'warning' : 'success'}>{entries.length} log client</StatusPill>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Entri tersimpan</p><p className="mt-1 text-2xl font-black">{entries.length}/{MAX_CLIENT_ERROR_LOGS}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Error terakhir</p><p className="mt-1 font-extrabold">{entries[0] ? new Date(entries[0].at).toLocaleString('id-ID') : 'Belum ada'}</p></div>
          <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Panic Rust</p><p className="mt-1 font-extrabold">{panicLog ? 'Ada' : 'Tidak ada'}</p></div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <Field label="Cari log"><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="bitcoin, crypto, render, panic..." /></Field>
          <div className="flex flex-wrap items-end gap-2">
            <button className="btn" onClick={() => load().catch((err) => setError(String(err)))}><RefreshCw size={16} /> Refresh</button>
            <button className="btn" disabled={!entries.length && !panicLog} onClick={() => copyText(formatClientErrors(entries, panicLog), 'Semua log')}><ClipboardCopy size={16} /> Salin semua</button>
            {!confirmClear ? <button className="btn" disabled={!entries.length && !panicLog} onClick={() => setConfirmClear(true)}><Trash2 size={16} /> Clear log</button> : <button className="btn btn-primary" onClick={clearAll}>Yakin clear semua</button>}
          </div>
        </div>
        <p className="muted mt-3 text-sm">Catatan jujur: bila Android/WebView membunuh proses secara native, log JavaScript bisa saja tidak sempat tertulis. Panic Rust tetap dicatat bila crash berasal dari Rust; bila halaman ini kosong setelah force close, pola kejadiannya tetap perlu dicatat.</p>
      </Card>

      {panicLog && <Card><SectionTitle title="Panic Rust" subtitle="Log panic dibatasi ukuran file lokal dan ikut dibersihkan saat Clear log ditekan." /><pre className="glass-soft whitespace-pre-wrap break-words p-3 text-xs [overflow-wrap:anywhere]">{panicLog}</pre><button className="btn mt-3" onClick={() => copyText(panicLog, 'Panic log')}>Salin panic log</button></Card>}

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
