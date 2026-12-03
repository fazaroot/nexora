import { useEffect, useRef, useState } from 'react';
import { Clipboard, KeyRound, Play, Plus, RefreshCw, Save, Server, ShieldCheck, TerminalSquare, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthInput, ConnectionHistory, ExecOutput, VaultStatus, VpsMetrics, VpsServer, VpsServerInput } from '../lib/types';
import { bytesLabel, formatDateTime, formatNumber, uptimeLabel } from '../lib/utils';
import { Card, EmptyState, ErrorBox, Field, Loading, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

const emptyServer: VpsServerInput = { id: null, name: '', host: '', port: 22, username: 'root', auth_method: 'password', os: '', description: '', backup_path: null };

function parseUnknownFingerprint(message: string) {
  const marker = 'host key unknown:';
  const index = message.indexOf(marker);
  return index >= 0 ? message.slice(index + marker.length).trim() : null;
}

export function VpsPage() {
  const [servers, setServers] = useState<VpsServer[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [form, setForm] = useState<VpsServerInput>(emptyServer);
  const [editing, setEditing] = useState(false);
  const [auth, setAuth] = useState<AuthInput>({ password: '', private_key: '', key_passphrase: '', use_saved_secret: false });
  const [vault, setVault] = useState<VaultStatus>({ configured: false, unlocked: false });
  const [passphrase, setPassphrase] = useState('');
  const [metrics, setMetrics] = useState<VpsMetrics | null>(null);
  const [toolOutput, setToolOutput] = useState<ExecOutput | null>(null);
  const [history, setHistory] = useState<ConnectionHistory[]>([]);
  const [sessions, setSessions] = useState<{ id: string; serverName: string; output: string }[]>([]);
  const [activeSession, setActiveSession] = useState('');
  const [terminalInput, setTerminalInput] = useState('');
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [fontSize, setFontSize] = useState(13);
  const [pendingDestructive, setPendingDestructive] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const terminalRef = useRef<HTMLPreElement>(null);

  const selected = servers.find((server) => server.id === selectedId) ?? servers[0];

  const load = async () => {
    const [serverList, vaultStatus] = await Promise.all([api.listVpsServers(), api.vaultStatus()]);
    setServers(serverList); setVault(vaultStatus);
    if (!selectedId && serverList[0]) setSelectedId(serverList[0].id);
    if (serverList[0]) setHistory(await api.vpsConnectionHistory(serverList[0].id));
  };
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);
  useEffect(() => { if (selected) { setForm({ ...selected, backup_path: selected.backup_path }); api.vpsConnectionHistory(selected.id).then(setHistory).catch(() => undefined); } }, [selectedId]);
  useEffect(() => { terminalRef.current?.scrollTo({ top: terminalRef.current.scrollHeight }); }, [sessions, activeSession]);

  useEffect(() => {
    if (!activeSession) return;
    const timer = setInterval(async () => {
      try {
        const output = await api.sshPollOutput(activeSession);
        if (output) setSessions((current) => current.map((session) => session.id === activeSession ? { ...session, output: (session.output + output).slice(-120000) } : session));
      } catch { /* session may be closed */ }
    }, 600);
    return () => clearInterval(timer);
  }, [activeSession]);

  const run = async (fn: () => Promise<void>) => {
    setLoading(true); setError(''); setSuccess('');
    try { await fn(); } catch (err) { setError(String(err)); } finally { setLoading(false); }
  };

  const saveServer = () => run(async () => {
    const saved = await api.saveVpsServer({ ...form, backup_path: form.backup_path?.trim() ? form.backup_path.trim() : null });
    setSelectedId(saved.id); setEditing(false); setSuccess('Profil VPS tersimpan.'); await load();
  });

  const deleteServer = (server: VpsServer) => run(async () => {
    if (!window.confirm(`Hapus profil ${server.name}?`)) return;
    await api.deleteVpsServer(server.id); setSelectedId(''); setSuccess('Profil VPS dihapus.'); await load();
  });

  const withHostKeyRetry = async (action: (authInput: AuthInput) => Promise<void>) => {
    try { await action(auth); } catch (err) {
      const message = String(err);
      const fingerprint = parseUnknownFingerprint(message);
      if (fingerprint && selected) {
        const trust = window.confirm(`Host key belum dikenal untuk ${selected.name}.\n\nFingerprint:\n${fingerprint}\n\nPercaya fingerprint ini dan coba lagi?`);
        if (trust) { await action({ ...auth, trust_host_key: fingerprint }); return; }
      }
      throw err;
    }
  };

  const testConnection = () => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => {
      const result = await api.vpsTestConnection(selected.id, authInput);
      setSuccess(`${result.message}. Fingerprint: ${result.host_fingerprint}`);
    });
    await load();
  });

  const fetchMetrics = () => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => setMetrics(await api.vpsMetrics(selected.id, authInput)));
    await load();
  });

  const runTool = (tool: string) => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => setToolOutput(await api.vpsTool(selected.id, tool, authInput)));
  });

  const openTerminal = () => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => {
      const result = await api.sshOpenSession(selected.id, authInput);
      setSessions((current) => [...current, { id: result.session_id, serverName: selected.name, output: `Terhubung ke ${selected.name}. Host key: ${result.host_fingerprint}\n` }]);
      setActiveSession(result.session_id);
    });
  });

  const sendTerminalLine = async (line: string, confirmed = false) => {
    if (!activeSession) return;
    const risk = await api.classifyCommand(line);
    if (risk.destructive && !confirmed) { setPendingDestructive(line); return; }
    await api.sshSendInput(activeSession, `${line}\n`, confirmed);
    setCommandHistory((current) => [line, ...current].slice(0, 50));
    setTerminalInput(''); setHistoryIndex(-1); setPendingDestructive(null);
  };

  const closeSession = async (sessionId: string) => {
    await api.sshCloseSession(sessionId);
    setSessions((current) => current.filter((session) => session.id !== sessionId));
    if (activeSession === sessionId) setActiveSession('');
  };

  const saveSecret = (kind: string, secret?: string | null) => selected && run(async () => {
    if (!secret) throw new Error('Secret kosong');
    await api.saveVpsSecret(selected.id, kind, secret);
    setSuccess('Secret tersimpan terenkripsi di vault.'); await load();
  });

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Saku VPS" subtitle="Profil, monitoring, tools, dan terminal SSH nyata. Host key diverifikasi; secret tidak disimpan plaintext." action={<button className="btn btn-primary" onClick={() => { setForm(emptyServer); setEditing(true); }}><Plus size={16} /> Server</button>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        {loading && <Loading label="Memproses" />}
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {servers.map((server) => (
            <button key={server.id} className={`glass-soft p-3 text-left ${selected?.id === server.id ? 'outline outline-1 outline-[var(--accent)]' : ''}`} onClick={() => setSelectedId(server.id)}>
              <div className="flex items-center justify-between gap-2"><strong>{server.name}</strong><StatusPill tone={server.status === 'online' ? 'success' : server.status === 'error' ? 'error' : 'muted'}>{server.status}</StatusPill></div>
              <p className="muted mt-1 text-sm">{server.username}@{server.host}:{server.port}</p>
              <p className="faint text-xs">Terakhir: {formatDateTime(server.last_connection_at)} • Secret: {server.has_saved_secret ? 'tersimpan' : 'belum'}</p>
            </button>
          ))}
        </div>
        {!servers.length && <EmptyState title="Belum ada server" body="Tambahkan VPS untuk mulai monitoring dan terminal SSH." />}
      </Card>

      {(editing || selected) && <Card>
        <SectionTitle title={editing ? 'Profil Server' : selected?.name ?? 'Profil Server'} subtitle="Password/private key hanya dipakai untuk koneksi atau disimpan terenkripsi di vault." action={selected && !editing ? <button className="btn" onClick={() => setEditing(true)}>Edit</button> : undefined} />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Nama"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Host / IP"><input className="input" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} /></Field>
          <Field label="Port SSH"><input className="input" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })} /></Field>
          <Field label="Username"><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Metode auth"><select className="input" value={form.auth_method} onChange={(e) => setForm({ ...form, auth_method: e.target.value })}><option value="password">Password</option><option value="key">SSH key</option></select></Field>
          <Field label="OS"><input className="input" value={form.os} onChange={(e) => setForm({ ...form, os: e.target.value })} placeholder="Debian 12" /></Field>
          <Field label="Path backup opsional"><input className="input" value={form.backup_path ?? ''} onChange={(e) => setForm({ ...form, backup_path: e.target.value })} placeholder="/var/backups" /></Field>
          <Field label="Deskripsi"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={saveServer}><Save size={16} /> Simpan profil</button>
          {selected && <button className="btn btn-danger" onClick={() => deleteServer(selected)}><Trash2 size={16} /> Hapus</button>}
          {editing && <button className="btn" onClick={() => setEditing(false)}>Batal</button>}
        </div>
      </Card>}

      {selected && <Card>
        <SectionTitle title="Autentikasi & Vault" subtitle="Vault memakai passphrase untuk mengenkripsi secret tersimpan. Android Keystore wrapping belum diklaim sebelum plugin native terverifikasi." />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Password SSH (transien)"><input className="input" type="password" value={auth.password ?? ''} onChange={(e) => setAuth({ ...auth, password: e.target.value })} autoComplete="current-password" /></Field>
          <Field label="Passphrase key"><input className="input" type="password" value={auth.key_passphrase ?? ''} onChange={(e) => setAuth({ ...auth, key_passphrase: e.target.value })} /></Field>
          <div className="md:col-span-2"><Field label="Private key SSH"><textarea className="input min-h-28 font-mono text-xs" value={auth.private_key ?? ''} onChange={(e) => setAuth({ ...auth, private_key: e.target.value })} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" /></Field></div>
        </div>
        <label className="muted mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(auth.use_saved_secret)} onChange={(e) => setAuth({ ...auth, use_saved_secret: e.target.checked })} /> Gunakan secret tersimpan bila field kosong</label>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <Field label="Passphrase vault"><input className="input" type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder={vault.configured ? 'Vault sudah dibuat' : 'Minimal 8 karakter'} /></Field>
          <div className="flex items-end gap-2">
            {!vault.configured ? <button className="btn btn-primary" onClick={() => run(async () => { await api.vaultSetup(passphrase); setPassphrase(''); setSuccess('Vault dibuat dan terbuka.'); await load(); })}><KeyRound size={16} /> Buat vault</button> : vault.unlocked ? <button className="btn" onClick={() => run(async () => { await api.vaultLock(); await load(); })}>Kunci vault</button> : <button className="btn btn-primary" onClick={() => run(async () => { await api.vaultUnlock(passphrase); setPassphrase(''); setSuccess('Vault terbuka.'); await load(); })}>Buka vault</button>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <StatusPill tone={vault.unlocked ? 'success' : 'muted'}>{vault.unlocked ? 'Vault terbuka' : 'Vault terkunci'}</StatusPill>
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('password', auth.password)}>Simpan password</button>
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('private_key', auth.private_key)}>Simpan private key</button>
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('key_passphrase', auth.key_passphrase)}>Simpan passphrase key</button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={testConnection}><ShieldCheck size={16} /> Tes koneksi</button>
          <button className="btn" onClick={fetchMetrics}><RefreshCw size={16} /> Ambil metrics</button>
          <button className="btn" onClick={openTerminal}><TerminalSquare size={16} /> Buka terminal</button>
        </div>
        <p className="muted mt-3 text-sm">Host fingerprint tersimpan: {selected.host_fingerprint ?? 'belum ada — koneksi pertama akan meminta konfirmasi'}</p>
      </Card>}

      {metrics && <Card>
        <SectionTitle title="Monitoring" subtitle="Diambil dari perintah read-only lewat SSH. Jika koneksi gagal, metrics tidak dipalsukan." />
        <div className="grid gap-3 md:grid-cols-4">
          <Metric label="CPU" value={`${formatNumber(metrics.cpu_percent)}%`} />
          <Metric label="RAM" value={`${formatNumber(metrics.ram_used_mb, 0)} / ${formatNumber(metrics.ram_total_mb, 0)} MB`} />
          <Metric label="Disk /" value={`${formatNumber(metrics.disk_used_percent, 0)}% • bebas ${metrics.disk_available ?? '—'}`} />
          <Metric label="Uptime" value={uptimeLabel(metrics.uptime_seconds)} />
          <Metric label="Load" value={metrics.load_average ?? '—'} />
          <Metric label="OS" value={metrics.os ?? '—'} />
          <Metric label="Network RX" value={bytesLabel(metrics.network_rx_bytes)} />
          <Metric label="Network TX" value={bytesLabel(metrics.network_tx_bytes)} />
        </div>
        {metrics.services_preview && <pre className="terminal mt-4 max-h-56 overflow-auto p-3 text-xs">{metrics.services_preview}</pre>}
      </Card>}

      {selected && <Card>
        <SectionTitle title="VPS Tools" subtitle="Setiap tool menjalankan perintah SSH tetap yang aman/read-only." />
        <div className="flex flex-wrap gap-2">
          {[['services', 'Services'], ['processes', 'Processes'], ['disk', 'Disk'], ['logs', 'Logs'], ['network', 'Network'], ['docker', 'Docker'], ['uptime', 'Uptime'], ['backup', 'Backup']].map(([tool, label]) => <button key={tool} className="btn" onClick={() => runTool(tool)}>{label}</button>)}
        </div>
        {toolOutput && <div className="mt-4"><p className="muted text-sm">Exit status: {toolOutput.exit_status ?? '—'} • Host key: {toolOutput.host_fingerprint}</p><pre className="terminal mt-2 max-h-80 overflow-auto p-3 text-xs">{toolOutput.stdout}{toolOutput.stderr ? `\n[stderr]\n${toolOutput.stderr}` : ''}</pre></div>}
      </Card>}

      <Card>
        <SectionTitle title="SSH Terminal" subtitle="Input dikirim apa adanya ke shell server. Perintah destruktif meminta konfirmasi sebelum dikirim." action={<div className="flex items-center gap-2"><button className="btn !px-2" onClick={() => setFontSize(Math.max(10, fontSize - 1))}>A-</button><button className="btn !px-2" onClick={() => setFontSize(Math.min(20, fontSize + 1))}>A+</button></div>} />
        <div className="mb-3 flex flex-wrap gap-2">
          {sessions.map((session) => <span key={session.id} className="chip"><button onClick={() => setActiveSession(session.id)}>{session.serverName}</button><button aria-label="Tutup sesi" onClick={() => closeSession(session.id)}><X size={14} /></button></span>)}
          {!sessions.length && <span className="muted text-sm">Belum ada sesi aktif.</span>}
        </div>
        <pre ref={terminalRef} className="terminal h-80 overflow-auto p-3" style={{ fontSize }}>{sessions.find((session) => session.id === activeSession)?.output ?? 'Buka terminal dari server terpilih untuk mulai.'}</pre>
        {pendingDestructive && <div className="mt-3 rounded-2xl border border-[rgba(255,189,74,.4)] bg-[rgba(255,189,74,.10)] p-3"><p className="font-bold">Perintah destruktif terdeteksi</p><code className="mt-1 block break-all text-sm">{pendingDestructive}</code><div className="mt-3 flex gap-2"><button className="btn btn-danger" onClick={() => sendTerminalLine(pendingDestructive, true)}>Kirim tetap</button><button className="btn" onClick={() => setPendingDestructive(null)}>Batal</button></div></div>}
        <div className="mt-3 flex gap-2">
          <input className="input font-mono" value={terminalInput} disabled={!activeSession} placeholder="Ketik perintah lalu Enter" onChange={(e) => setTerminalInput(e.target.value)} onKeyDown={(e) => {
            if (e.key === 'Enter') sendTerminalLine(terminalInput).catch((err) => setError(String(err)));
            if (e.key === 'ArrowUp') { e.preventDefault(); const next = Math.min(commandHistory.length - 1, historyIndex + 1); setHistoryIndex(next); setTerminalInput(commandHistory[next] ?? ''); }
            if (e.key === 'ArrowDown') { e.preventDefault(); const next = Math.max(-1, historyIndex - 1); setHistoryIndex(next); setTerminalInput(next >= 0 ? commandHistory[next] : ''); }
          }} />
          <button className="btn btn-primary" disabled={!activeSession} onClick={() => sendTerminalLine(terminalInput).catch((err) => setError(String(err)))}><Play size={16} /> Kirim</button>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(sessions.find((s) => s.id === activeSession)?.output ?? '')}><Clipboard size={16} /> Copy</button>
          <button className="btn" onClick={async () => { const text = await navigator.clipboard?.readText().catch(() => ''); if (text) setTerminalInput(text); }}>Paste</button>
        </div>
      </Card>

      {selected && <Card>
        <SectionTitle title="Riwayat Koneksi" subtitle="Status terakhir dari percobaan koneksi/monitoring." />
        <div className="space-y-2">{history.map((item) => <div key={item.id} className="glass-soft flex items-center justify-between p-3"><span><strong>{item.status}</strong><span className="muted block text-sm">{item.message}</span></span><span className="faint text-xs">{formatDateTime(item.created_at)}</span></div>)}{!history.length && <p className="muted text-sm">Belum ada riwayat.</p>}</div>
      </Card>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 font-extrabold">{value}</p></div>;
}
