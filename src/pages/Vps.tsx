import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Clipboard, Clock3, Download, File, Folder, FolderPlus, HardDrive, KeyRound, Pencil, Play, Plus, RefreshCw, Save, Server, ShieldCheck, Smartphone, TerminalSquare, Trash2, Upload, X, Zap } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthInput, BiometricStatus, ConnectionHistory, ExecOutput, FileTransferResult, LocalCommandOutput, LocalDeviceInfo, LocalDirectory, LocalFileEntry, LocalRoot, SftpList, SshSnippet, VaultStatus, VpsMetrics, VpsServer, VpsServerInput } from '../lib/types';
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
  const [biometric, setBiometric] = useState<BiometricStatus>({ available: false, enabled: false, error: null });
  const [passphrase, setPassphrase] = useState('');
  const [metrics, setMetrics] = useState<VpsMetrics | null>(null);
  const [toolOutput, setToolOutput] = useState<ExecOutput | null>(null);
  const [snippets, setSnippets] = useState<SshSnippet[]>([]);
  const [snippetForm, setSnippetForm] = useState({ name: '', command: '' });
  const [cronContent, setCronContent] = useState('');
  const [cronOutput, setCronOutput] = useState<ExecOutput | null>(null);
  const [sftpPath, setSftpPath] = useState('.');
  const [sftpList, setSftpList] = useState<SftpList | null>(null);
  const [localRoots, setLocalRoots] = useState<LocalRoot[]>([]);
  const [sftpRootPath, setSftpRootPath] = useState('');
  const [sftpLocalPath, setSftpLocalPath] = useState('');
  const [transferResult, setTransferResult] = useState<FileTransferResult | null>(null);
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
    const [serverList, vaultStatus, biometricStatus, snippetList, roots] = await Promise.all([api.listVpsServers(), api.vaultStatus(), api.biometricStatus().catch(() => ({ available: false, enabled: false, error: 'Biometric tidak tersedia' })), api.listSshSnippets(), api.localRoots().catch(() => [])]);
    setServers(serverList); setVault(vaultStatus); setBiometric(biometricStatus); setSnippets(snippetList); setLocalRoots(roots);
    const writableRoot = roots.find((root) => root.writable) ?? roots[0];
    if (writableRoot) { setSftpRootPath((current) => current || writableRoot.path); setSftpLocalPath((current) => current || `${writableRoot.path}/nexora-sftp-download`); }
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

  const saveSnippet = () => run(async () => {
    const saved = await api.saveSshSnippet({ name: snippetForm.name, command: snippetForm.command });
    setSnippets((current) => [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
    setSnippetForm({ name: '', command: '' }); setSuccess('Snippet tersimpan.');
  });

  const runSnippet = async (snippet: SshSnippet) => {
    if (!activeSession) { setTerminalInput(snippet.command); setSuccess('Snippet dimasukkan ke input terminal. Buka terminal dulu untuk menjalankannya.'); return; }
    await sendTerminalLine(snippet.command);
  };

  const loadCron = () => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => { const output = await api.vpsCronGet(selected.id, authInput); setCronContent(output.stdout); setCronOutput(output); });
  });

  const saveCron = () => selected && run(async () => {
    if (!window.confirm('Simpan crontab ini ke VPS? NEXORA akan membuat backup crontab lama di home server bila ada.')) return;
    await withHostKeyRetry(async (authInput) => { const output = await api.vpsCronSet(selected.id, authInput, cronContent); setCronOutput(output); setSuccess(output.stdout || 'Crontab tersimpan.'); });
  });

  const listSftp = (path = sftpPath) => selected && run(async () => {
    await withHostKeyRetry(async (authInput) => { const list = await api.sftpList(selected.id, authInput, path); setSftpList(list); setSftpPath(list.path); });
  });

  const downloadSftp = (remotePath: string) => selected && run(async () => {
    const filename = remotePath.split('/').filter(Boolean).pop() ?? 'download';
    const localPath = sftpLocalPath.endsWith(filename) ? sftpLocalPath : `${sftpRootPath}/${filename}`;
    await withHostKeyRetry(async (authInput) => { const result = await api.sftpDownload(selected.id, authInput, remotePath, sftpRootPath, localPath); setTransferResult(result); setSftpLocalPath(result.local_path ?? localPath); setSuccess(`${result.message}: ${result.local_path}`); });
  });

  const uploadSftp = () => selected && run(async () => {
    if (!window.confirm(`Upload file lokal ke ${sftpPath}? File remote dengan nama sama dapat tertimpa.`)) return;
    await withHostKeyRetry(async (authInput) => { const result = await api.sftpUpload(selected.id, authInput, sftpPath, sftpRootPath, sftpLocalPath); setTransferResult(result); setSuccess(`${result.message}: ${result.remote_path}`); });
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
              <p className="faint text-xs">Terakhir: {formatDateTime(server.last_connection_at)} • Auth: {server.auth_method === 'none' ? 'none' : server.has_saved_secret ? 'secret tersimpan' : 'secret belum'}</p>
            </button>
          ))}
        </div>
        {!servers.length && <EmptyState title="Belum ada server" body="Tambahkan VPS untuk mulai monitoring dan terminal SSH." />}
      </Card>

      <LocalDevicePanel />

      {(editing || selected) && <Card>
        <SectionTitle title={editing ? 'Profil Server' : selected?.name ?? 'Profil Server'} subtitle="Password/private key hanya dipakai untuk koneksi atau disimpan terenkripsi di vault." action={selected && !editing ? <button className="btn" onClick={() => setEditing(true)}>Edit</button> : undefined} />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Nama"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Host / IP"><input className="input" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} /></Field>
          <Field label="Port SSH"><input className="input" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })} /></Field>
          <Field label="Username"><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Metode auth"><select className="input" value={form.auth_method} onChange={(e) => setForm({ ...form, auth_method: e.target.value })}><option value="password">Password</option><option value="key">SSH key</option><option value="none">None (tanpa password/key)</option></select></Field>
          <Field label="OS"><input className="input" value={form.os} onChange={(e) => setForm({ ...form, os: e.target.value })} placeholder="Debian 12" /></Field>
          <Field label="Path backup opsional"><input className="input" value={form.backup_path ?? ''} onChange={(e) => setForm({ ...form, backup_path: e.target.value })} placeholder="/var/backups" /></Field>
          <Field label="Deskripsi"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
        {form.auth_method === 'none' && <p className="glass-soft mt-3 p-3 text-sm">Mode none hanya berhasil jika server SSH memang mengizinkan autentikasi none untuk username tersebut. Host key tetap diverifikasi.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={saveServer}><Save size={16} /> Simpan profil</button>
          {selected && <button className="btn btn-danger" onClick={() => deleteServer(selected)}><Trash2 size={16} /> Hapus</button>}
          {editing && <button className="btn" onClick={() => setEditing(false)}>Batal</button>}
        </div>
      </Card>}

      {selected && <Card>
        <SectionTitle title="Autentikasi & Vault" subtitle="Vault memakai passphrase Argon2id + AES-256-GCM. Biometric memakai Android Keystore untuk membungkus kunci vault; passphrase tetap jadi cadangan." />
        {selected.auth_method === 'none' ? <div className="glass-soft p-3 text-sm">Profil ini memakai auth <strong>none</strong>. Tidak ada password/private key yang dikirim; koneksi hanya berhasil jika server mengizinkan none auth. Verifikasi host key tetap aktif.</div> : <>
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
          <StatusPill tone={biometric.enabled ? 'success' : biometric.available ? 'info' : 'muted'}>{biometric.enabled ? 'Biometric aktif' : biometric.available ? 'Biometric tersedia' : 'Biometric tidak tersedia'}</StatusPill>
          {biometric.enabled && !vault.unlocked && <button className="btn btn-primary" onClick={() => run(async () => { await api.biometricUnlock(); setSuccess('Vault terbuka dengan biometric.'); await load(); })}>Buka dengan biometric</button>}
          {!biometric.enabled && <button className="btn" disabled={!vault.unlocked || !biometric.available} onClick={() => run(async () => { await api.biometricEnable(); setSuccess('Biometric Keystore aktif untuk vault.'); await load(); })}>Aktifkan biometric</button>}
          {biometric.enabled && <button className="btn" onClick={() => run(async () => { if (!window.confirm('Nonaktifkan biometric vault? Passphrase tetap bisa dipakai.')) return; await api.biometricDisable(); setSuccess('Biometric vault dinonaktifkan.'); await load(); })}>Nonaktifkan biometric</button>}
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('password', auth.password)}>Simpan password</button>
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('private_key', auth.private_key)}>Simpan private key</button>
          <button className="btn" disabled={!vault.unlocked} onClick={() => saveSecret('key_passphrase', auth.key_passphrase)}>Simpan passphrase key</button>
        </div>
        {biometric.error && <p className="muted mt-2 text-sm">Biometric: {biometric.error}</p>}
        </>}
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

      {selected && <Card>
        <SectionTitle title="SFTP File Transfer" subtitle="Transfer file dua arah lewat SFTP dengan host key yang sama. Batas 25 MB per file; file lokal hanya dari root HP Ini yang diizinkan." />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Path remote"><input className="input font-mono" value={sftpPath} onChange={(e) => setSftpPath(e.target.value)} placeholder="." /></Field>
          <Field label="Root lokal"><select className="input" value={sftpRootPath} onChange={(e) => setSftpRootPath(e.target.value)}>{localRoots.map((root) => <option key={root.path} value={root.path}>{root.label} — {root.path}</option>)}</select></Field>
          <div className="md:col-span-2"><Field label="Path file lokal untuk upload / tujuan download"><input className="input font-mono" value={sftpLocalPath} onChange={(e) => setSftpLocalPath(e.target.value)} /></Field></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => listSftp()}><Folder size={16} /> Buka folder remote</button>
          <button className="btn" onClick={uploadSftp}><Upload size={16} /> Upload ke path remote</button>
        </div>
        {transferResult && <p className="glass-soft mt-3 p-3 text-sm">{transferResult.message} • {bytesLabel(transferResult.bytes)} • {transferResult.remote_path}</p>}
        {sftpList && <div className="mt-4 space-y-2">{sftpList.entries.map((entry) => <div key={entry.path} className="glass-soft flex items-center justify-between gap-3 p-3"><button className="min-w-0 text-left" onClick={() => entry.is_dir ? listSftp(entry.path) : setSftpPath(entry.path)}><span className="flex items-center gap-2 font-bold">{entry.is_dir ? <Folder size={16} /> : <File size={16} />}<span className="truncate">{entry.name}</span></span><span className="muted block truncate text-xs">{entry.path} • {entry.is_dir ? 'folder' : bytesLabel(entry.size_bytes)}</span></button>{!entry.is_dir && <button className="btn shrink-0" onClick={() => downloadSftp(entry.path)}><Download size={16} /> Download</button>}</div>)}{!sftpList.entries.length && <p className="muted text-sm">Folder remote kosong.</p>}</div>}
      </Card>}

      {selected && <Card>
        <SectionTitle title="Cronjob Manager" subtitle="Baca dan simpan crontab user SSH. Saat simpan, NEXORA membuat backup crontab lama di home server bila ada." action={<button className="btn" onClick={loadCron}><Clock3 size={16} /> Muat crontab</button>} />
        <Field label="Crontab"><textarea className="input min-h-44 font-mono text-xs" value={cronContent} onChange={(e) => setCronContent(e.target.value)} placeholder="# contoh: */5 * * * * /usr/bin/uptime >> /tmp/uptime.log" /></Field>
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-primary" onClick={saveCron}><Save size={16} /> Simpan crontab</button></div>
        {cronOutput && <pre className="terminal mt-3 max-h-56 overflow-auto p-3 text-xs">{cronOutput.stdout}{cronOutput.stderr ? `\n[stderr]\n${cronOutput.stderr}` : ''}</pre>}
      </Card>}

      <Card>
        <SectionTitle title="SSH Terminal" subtitle="Input dikirim apa adanya ke shell server. Perintah destruktif meminta konfirmasi sebelum dikirim." action={<div className="flex items-center gap-2"><button className="btn !px-2" onClick={() => setFontSize(Math.max(10, fontSize - 1))}>A-</button><button className="btn !px-2" onClick={() => setFontSize(Math.min(20, fontSize + 1))}>A+</button></div>} />
        <div className="mb-3 flex flex-wrap gap-2">
          {sessions.map((session) => <span key={session.id} className="chip"><button onClick={() => setActiveSession(session.id)}>{session.serverName}</button><button aria-label="Tutup sesi" onClick={() => closeSession(session.id)}><X size={14} /></button></span>)}
          {!sessions.length && <span className="muted text-sm">Belum ada sesi aktif.</span>}
        </div>
        <pre ref={terminalRef} className="terminal h-80 overflow-auto p-3" style={{ fontSize }}>{sessions.find((session) => session.id === activeSession)?.output ?? 'Buka terminal dari server terpilih untuk mulai.'}</pre>
        {pendingDestructive && <div className="mt-3 rounded-2xl border border-[rgba(255,189,74,.4)] bg-[rgba(255,189,74,.10)] p-3"><p className="font-bold">Perintah destruktif terdeteksi</p><code className="mt-1 block break-all text-sm">{pendingDestructive}</code><div className="mt-3 flex gap-2"><button className="btn btn-danger" onClick={() => sendTerminalLine(pendingDestructive, true)}>Kirim tetap</button><button className="btn" onClick={() => setPendingDestructive(null)}>Batal</button></div></div>}
        <div className="mt-4 rounded-2xl border border-[var(--border)] p-3">
          <div className="mb-3 flex items-center gap-2 font-bold"><Zap size={16} /> Snippet perintah cepat</div>
          <div className="flex flex-wrap gap-2">{snippets.map((snippet) => <span key={snippet.id} className="chip"><button onClick={() => runSnippet(snippet).catch((err) => setError(String(err)))}>{snippet.name}</button><button aria-label="Hapus snippet" onClick={() => run(async () => { await api.deleteSshSnippet(snippet.id); setSnippets((current) => current.filter((item) => item.id !== snippet.id)); })}><X size={14} /></button></span>)}{!snippets.length && <span className="muted text-sm">Belum ada snippet. Contoh: docker compose up -d, systemctl restart nginx.</span>}</div>
          <div className="mt-3 grid gap-3 md:grid-cols-[1fr_2fr_auto]">
            <Field label="Nama snippet"><input className="input" value={snippetForm.name} onChange={(e) => setSnippetForm({ ...snippetForm, name: e.target.value })} placeholder="Restart nginx" /></Field>
            <Field label="Perintah"><input className="input font-mono" value={snippetForm.command} onChange={(e) => setSnippetForm({ ...snippetForm, command: e.target.value })} placeholder="systemctl restart nginx" /></Field>
            <div className="flex items-end"><button className="btn btn-primary" onClick={saveSnippet}><Save size={16} /> Simpan</button></div>
          </div>
        </div>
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

function LocalDevicePanel() {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<LocalDeviceInfo | null>(null);
  const [roots, setRoots] = useState<LocalRoot[]>([]);
  const [rootPath, setRootPath] = useState('');
  const [directory, setDirectory] = useState<LocalDirectory | null>(null);
  const [preview, setPreview] = useState<{ name: string; text: string } | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [command, setCommand] = useState('pwd; ls -la');
  const [output, setOutput] = useState<LocalCommandOutput | null>(null);
  const [pendingDestructive, setPendingDestructive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const activeRoot = roots.find((root) => root.path === rootPath);
  const loadDirectory = async (root: string, path: string) => {
    const next = await api.localListDirectory(root, path);
    setDirectory(next); setPreview(null);
  };
  const load = async () => {
    setBusy(true); setError(''); setSuccess('');
    try {
      const [deviceInfo, rootList] = await Promise.all([api.localDeviceInfo(), api.localRoots()]);
      setInfo(deviceInfo); setRoots(rootList);
      const first = rootList[0];
      if (first) { setRootPath(first.path); await loadDirectory(first.path, first.path); }
    } catch (err) { setError(String(err)); } finally { setBusy(false); }
  };
  useEffect(() => { if (open && !info) load(); }, [open]);

  const runLocal = async (fn: () => Promise<void>) => {
    setBusy(true); setError(''); setSuccess('');
    try { await fn(); } catch (err) { setError(String(err)); } finally { setBusy(false); }
  };
  const chooseRoot = (root: LocalRoot) => runLocal(async () => { setRootPath(root.path); await loadDirectory(root.path, root.path); });
  const openEntry = (entry: LocalFileEntry) => runLocal(async () => {
    if (entry.is_dir) await loadDirectory(rootPath, entry.path);
    else setPreview({ name: entry.name, text: await api.localReadText(rootPath, entry.path) });
  });
  const createFolder = () => directory && runLocal(async () => {
    const next = await api.localCreateDirectory(rootPath, directory.path, newFolder);
    setDirectory(next); setNewFolder(''); setSuccess('Folder dibuat di perangkat ini.');
  });
  const renameEntry = (entry: LocalFileEntry) => runLocal(async () => {
    const name = window.prompt('Nama baru', entry.name);
    if (!name) return;
    setDirectory(await api.localRenameEntry(rootPath, entry.path, name)); setSuccess('Nama berhasil diubah.');
  });
  const deleteEntry = (entry: LocalFileEntry) => runLocal(async () => {
    if (!window.confirm(`Hapus ${entry.is_dir ? 'folder' : 'file'} ${entry.name} dari perangkat ini?`)) return;
    setDirectory(await api.localDeleteEntry(rootPath, entry.path)); setPreview(null); setSuccess('Item dihapus dari perangkat ini.');
  });
  const runCommand = async (line = command, confirmed = false) => {
    if (!directory) return;
    const risk = await api.classifyCommand(line);
    if (risk.destructive && !confirmed) { setPendingDestructive(line); return; }
    await runLocal(async () => {
      setOutput(await api.localRunCommand(rootPath, directory.path, line, confirmed));
      setPendingDestructive(null);
    });
  };

  return (
    <Card>
      <SectionTitle title="HP Ini" subtitle="Pakai perangkat ini sebagai target lokal: info OS/RAM/storage, directory, dan CLI sandbox aplikasi. Bukan root; folder sistem privat Android tetap dibatasi OS." action={<button className="btn btn-primary" onClick={() => setOpen(!open)}><Smartphone size={16} /> {open ? 'Tutup' : 'Pakai HP ini'}</button>} />
      {open && <div className="space-y-4">
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        {busy && <Loading label="Membaca perangkat lokal" />}
        <div className="flex flex-wrap gap-2"><button className="btn" onClick={load}><RefreshCw size={16} /> Refresh info</button>{info && <StatusPill tone="success">{info.model ?? info.os_name}</StatusPill>}</div>
        {info && <div className="grid gap-3 md:grid-cols-4">
          <Metric label="OS" value={`${info.os_name}${info.os_version ? ` ${info.os_version}` : ''}`} />
          <Metric label="Perangkat" value={[info.manufacturer, info.brand, info.model].filter(Boolean).join(' ') || 'Tidak tersedia'} />
          <Metric label="CPU" value={`${info.cpu_model ?? 'Tidak tersedia'}${info.cpu_cores ? ` • ${info.cpu_cores} core` : ''}`} />
          <Metric label="RAM" value={`${bytesLabel(info.ram_available_bytes)} bebas / ${bytesLabel(info.ram_total_bytes)}`} />
          <Metric label="Uptime" value={uptimeLabel(info.uptime_seconds)} />
          <Metric label="Baterai" value={info.battery_percent === null ? 'Tidak tersedia' : `${info.battery_percent}% ${info.battery_status ?? ''}`} />
          <Metric label="Kernel" value={info.kernel ?? 'Tidak tersedia'} />
          <Metric label="Build" value={info.build_id ?? info.sdk_version ?? 'Tidak tersedia'} />
        </div>}
        {info && <div className="grid gap-3 md:grid-cols-3">{info.storage.map((volume) => <div key={`${volume.label}-${volume.path}`} className="glass-soft p-3"><p className="flex items-center gap-2 font-bold"><HardDrive size={16} /> {volume.label}</p><p className="muted mt-1 break-all text-xs">{volume.path}</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-black/30"><div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${volume.used_percent ?? 0}%` }} /></div><p className="muted mt-2 text-sm">{bytesLabel(volume.available_bytes)} bebas dari {bytesLabel(volume.total_bytes)}{volume.used_percent !== null ? ` • ${formatNumber(volume.used_percent, 0)}% terpakai` : ''}</p></div>)}</div>}
        <div>
          <SectionTitle title="Directory Lokal" subtitle="Jelajahi folder yang diizinkan Android untuk aplikasi ini. Penyimpanan bersama bisa terbatas oleh scoped storage." />
          <div className="flex flex-wrap gap-2">{roots.map((root) => <button key={root.path} className={`btn ${root.path === rootPath ? 'btn-primary' : ''}`} onClick={() => chooseRoot(root)}>{root.label}{root.writable ? '' : ' • read-only'}</button>)}</div>
          {directory && <div className="mt-3">
            <div className="flex flex-wrap items-center gap-2"><button className="btn" disabled={!directory.parent_path} onClick={() => directory.parent_path && runLocal(async () => loadDirectory(rootPath, directory.parent_path!))}><ChevronLeft size={16} /> Naik</button><code className="glass-soft break-all px-3 py-2 text-xs">{directory.path}</code></div>
            {activeRoot?.writable && <div className="mt-3 flex gap-2"><input className="input" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="Nama folder baru" /><button className="btn" onClick={createFolder}><FolderPlus size={16} /> Folder</button></div>}
            <div className="mt-3 space-y-2">{directory.entries.map((entry) => <div key={entry.path} className="glass-soft flex items-center gap-3 p-3"><button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openEntry(entry)}>{entry.is_dir ? <Folder className="accent shrink-0" size={20} /> : <File className="muted shrink-0" size={20} />}<span className="min-w-0"><strong className="block truncate">{entry.name}</strong><span className="muted block text-xs">{entry.is_dir ? 'Folder' : bytesLabel(entry.size_bytes)} • {formatDateTime(entry.modified_at)}</span></span></button>{activeRoot?.writable && <><button className="btn !px-2" onClick={() => renameEntry(entry)} aria-label="Rename"><Pencil size={15} /></button><button className="btn btn-danger !px-2" onClick={() => deleteEntry(entry)} aria-label="Hapus"><Trash2 size={15} /></button></>}</div>)}{!directory.entries.length && <p className="muted text-sm">Folder kosong.</p>}</div>
            {preview && <div className="mt-3"><p className="font-bold">Preview: {preview.name}</p><pre className="terminal mt-2 max-h-72 overflow-auto p-3 text-xs">{preview.text}</pre></div>}
          </div>}
        </div>
        <div>
          <SectionTitle title="CLI Lokal" subtitle="Perintah berjalan di shell sandbox aplikasi pada folder aktif, timeout 15 detik. Perintah destruktif meminta konfirmasi." />
          <div className="flex flex-wrap gap-2">{['pwd; ls -la', 'id; uname -a', 'df -h', 'cat /proc/meminfo | head -20', 'getprop ro.product.model'].map((item) => <button key={item} className="btn" onClick={() => { setCommand(item); runCommand(item).catch((err) => setError(String(err))); }}>{item}</button>)}</div>
          {pendingDestructive && <div className="mt-3 rounded-2xl border border-[rgba(255,189,74,.4)] bg-[rgba(255,189,74,.10)] p-3"><p className="font-bold">Perintah destruktif terdeteksi</p><code className="mt-1 block break-all text-sm">{pendingDestructive}</code><div className="mt-3 flex gap-2"><button className="btn btn-danger" onClick={() => runCommand(pendingDestructive, true)}>Jalankan tetap</button><button className="btn" onClick={() => setPendingDestructive(null)}>Batal</button></div></div>}
          <div className="mt-3 flex gap-2"><input className="input font-mono" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runCommand().catch((err) => setError(String(err))); }} placeholder="Contoh: ls -la" /><button className="btn btn-primary" onClick={() => runCommand().catch((err) => setError(String(err)))}><Play size={16} /> Run</button></div>
          {output && <div className="mt-3"><p className="muted text-sm">Exit: {output.exit_status ?? '—'}{output.timed_out ? ' • timeout' : ''} • {output.cwd}</p><pre className="terminal mt-2 max-h-80 overflow-auto p-3 text-xs">{output.stdout}{output.stderr ? `\n[stderr]\n${output.stderr}` : ''}</pre></div>}
        </div>
      </div>}
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 font-extrabold">{value}</p></div>;
}
