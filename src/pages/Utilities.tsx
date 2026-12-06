import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { api } from '../lib/api';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DocumentExtractResult, GithubSearchResult, LanDiscoveryResult, LocationIntegrityResult, NetworkDiagnosticResult, PdfDiagramResult, PortScanResult, SpeedTestResult, TcpPingResult, WifiAnalysisResult } from '../lib/types';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';
import { bytesLabel } from '../lib/utils';

type ToolId = 'converter' | 'calculator' | 'password' | 'json' | 'base64' | 'timestamp' | 'text' | 'network' | 'wifi' | 'lan' | 'speedtest' | 'ping' | 'github' | 'netdiag' | 'portscan' | 'fakegps' | 'qr' | 'ocr' | 'pdfdiagram' | 'file';

const tools: { id: ToolId; label: string }[] = [
  { id: 'converter', label: 'Unit Converter' }, { id: 'calculator', label: 'Calculator' }, { id: 'password', label: 'Password Generator' }, { id: 'json', label: 'JSON Formatter' }, { id: 'base64', label: 'Base64' }, { id: 'timestamp', label: 'Timestamp' }, { id: 'text', label: 'Text Tools' }, { id: 'network', label: 'Network Info' }, { id: 'wifi', label: 'WiFi Analyzer' }, { id: 'lan', label: 'LAN Discovery' }, { id: 'speedtest', label: 'Speed Test' }, { id: 'ping', label: 'Ping TCP' }, { id: 'github', label: 'GitHub Repo' }, { id: 'netdiag', label: 'Network Diagnostic' }, { id: 'portscan', label: 'Port Scan' }, { id: 'fakegps', label: 'Anti Fake GPS' }, { id: 'qr', label: 'QR Tools' }, { id: 'ocr', label: 'OCR & Dokumen' }, { id: 'pdfdiagram', label: 'PDF Diagram' }, { id: 'file', label: 'File Info' },
];

export function UtilitiesPage() {
  const [tool, setTool] = useState<ToolId>('converter');
  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Personal Utilities" subtitle="Setiap utilitas independen dan berjalan lokal di perangkat." />
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">{tools.map((item) => <button key={item.id} className={`btn whitespace-nowrap ${tool === item.id ? 'btn-primary' : ''}`} onClick={() => setTool(item.id)}>{item.label}</button>)}</div>
      </Card>
      {tool === 'converter' && <Converter />}
      {tool === 'calculator' && <Calculator />}
      {tool === 'password' && <PasswordGenerator />}
      {tool === 'json' && <JsonFormatter />}
      {tool === 'base64' && <Base64Tool />}
      {tool === 'timestamp' && <TimestampTool />}
      {tool === 'text' && <TextTools />}
      {tool === 'network' && <NetworkInfo />}
      {tool === 'wifi' && <WifiAnalyzer />}
      {tool === 'lan' && <LanDiscovery />}
      {tool === 'speedtest' && <SpeedTest />}
      {tool === 'ping' && <TcpPing />}
      {tool === 'github' && <GithubRepoSearch />}
      {tool === 'netdiag' && <NetworkDiagnostic />}
      {tool === 'portscan' && <PortScan />}
      {tool === 'fakegps' && <AntiFakeGps />}
      {tool === 'qr' && <QrTools />}
      {tool === 'ocr' && <OcrDocuments />}
      {tool === 'pdfdiagram' && <PdfDiagram />}
      {tool === 'file' && <FileInfo />}
    </div>
  );
}

function Converter() {
  const [kind, setKind] = useState<'length' | 'mass' | 'temperature' | 'data'>('length');
  const [value, setValue] = useState('1');
  const [from, setFrom] = useState('km');
  const [to, setTo] = useState('mi');
  const units = { length: ['m', 'km', 'mi', 'ft', 'in'], mass: ['g', 'kg', 'lb', 'oz'], temperature: ['C', 'F', 'K'], data: ['B', 'KB', 'MB', 'GB', 'TB'] }[kind];
  const result = useMemo(() => {
    const n = Number(value);
    if (!Number.isFinite(n)) return 'Input tidak valid';
    if (kind === 'temperature') {
      const celsius = from === 'C' ? n : from === 'F' ? (n - 32) * 5 / 9 : n - 273.15;
      const converted = to === 'C' ? celsius : to === 'F' ? celsius * 9 / 5 + 32 : celsius + 273.15;
      return `${converted.toFixed(4)} ${to}`;
    }
    const factors: Record<string, number> = { m: 1, km: 1000, mi: 1609.344, ft: 0.3048, in: 0.0254, g: 1, kg: 1000, lb: 453.59237, oz: 28.349523125, B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
    return `${(n * factors[from] / factors[to]).toPrecision(8)} ${to}`;
  }, [kind, value, from, to]);
  return <Card><SectionTitle title="Unit Converter" /><div className="grid gap-3 md:grid-cols-4"><Field label="Jenis"><select className="input" value={kind} onChange={(e) => { const next = e.target.value as typeof kind; setKind(next); const nextUnits = { length: ['km', 'mi'], mass: ['kg', 'lb'], temperature: ['C', 'F'], data: ['MB', 'GB'] }[next]; setFrom(nextUnits[0]); setTo(nextUnits[1]); }}><option value="length">Panjang</option><option value="mass">Massa</option><option value="temperature">Suhu</option><option value="data">Data</option></select></Field><Field label="Nilai"><input className="input" value={value} onChange={(e) => setValue(e.target.value)} /></Field><Field label="Dari"><select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>{units.map((unit) => <option key={unit}>{unit}</option>)}</select></Field><Field label="Ke"><select className="input" value={to} onChange={(e) => setTo(e.target.value)}>{units.map((unit) => <option key={unit}>{unit}</option>)}</select></Field></div><p className="glass-soft mt-4 p-4 text-2xl font-black">{result}</p></Card>;
}

function evaluateExpression(input: string): number {
  const tokens = input.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
  if (!tokens || tokens.join('') !== input.replace(/\s/g, '')) throw new Error('Ekspresi hanya boleh berisi angka dan + - * / ( )');
  let index = 0;
  const peek = () => tokens[index];
  const consume = (expected?: string) => { if (expected && tokens[index] !== expected) throw new Error(`Diharapkan ${expected}`); return tokens[index++]; };
  const parseFactor = (): number => {
    if (peek() === '(') { consume('('); const value = parseExpression(); consume(')'); return value; }
    if (peek() === '-') { consume('-'); return -parseFactor(); }
    const value = Number(consume());
    if (!Number.isFinite(value)) throw new Error('Angka tidak valid');
    return value;
  };
  const parseTerm = (): number => { let value = parseFactor(); while (peek() === '*' || peek() === '/') { const op = consume(); const right = parseFactor(); value = op === '*' ? value * right : value / right; } return value; };
  const parseExpression = (): number => { let value = parseTerm(); while (peek() === '+' || peek() === '-') { const op = consume(); const right = parseTerm(); value = op === '+' ? value + right : value - right; } return value; };
  const result = parseExpression();
  if (index !== tokens.length) throw new Error('Ekspresi tidak lengkap');
  return result;
}

function Calculator() {
  const [expression, setExpression] = useState('12 * (3 + 4)');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  return <Card><SectionTitle title="Calculator" subtitle="Parser lokal aman tanpa eval." />{error && <ErrorBox message={error} />}<Field label="Ekspresi"><input className="input font-mono" value={expression} onChange={(e) => setExpression(e.target.value)} /></Field><button className="btn btn-primary mt-3" onClick={() => { try { setResult(String(evaluateExpression(expression))); setError(''); } catch (err) { setError(String(err)); } }}>Hitung</button>{result && <p className="glass-soft mt-4 p-4 text-3xl font-black">{result}</p>}</Card>;
}

function PasswordGenerator() {
  const [length, setLength] = useState(20);
  const [symbols, setSymbols] = useState(true);
  const [password, setPassword] = useState('');
  const generate = () => {
    const alphabet = `abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789${symbols ? '!@#$%^&*()-_=+[]{};:,.?' : ''}`;
    const bytes = new Uint32Array(length);
    crypto.getRandomValues(bytes);
    setPassword(Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join(''));
  };
  return <Card><SectionTitle title="Password Generator" subtitle="Menggunakan crypto.getRandomValues di perangkat." /><div className="grid gap-3 md:grid-cols-3"><Field label="Panjang"><input className="input" type="number" min={8} max={128} value={length} onChange={(e) => setLength(Number(e.target.value))} /></Field><label className="muted flex items-end gap-2 pb-3"><input type="checkbox" checked={symbols} onChange={(e) => setSymbols(e.target.checked)} /> Simbol</label><div className="flex items-end"><button className="btn btn-primary" onClick={generate}>Generate</button></div></div>{password && <div className="glass-soft mt-4 p-4"><code className="break-all">{password}</code><button className="btn mt-3" onClick={() => navigator.clipboard?.writeText(password)}>Copy</button></div>}</Card>;
}

function JsonFormatter() {
  const [input, setInput] = useState('{"nexora":true}');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  return <Card><SectionTitle title="JSON Formatter" />{error && <ErrorBox message={error} />}<div className="grid gap-4 lg:grid-cols-2"><Field label="Input"><textarea className="input min-h-64 font-mono text-xs" value={input} onChange={(e) => setInput(e.target.value)} /></Field><Field label="Output"><textarea className="input min-h-64 font-mono text-xs" value={output} readOnly /></Field></div><div className="mt-3 flex gap-2"><button className="btn btn-primary" onClick={() => { try { setOutput(JSON.stringify(JSON.parse(input), null, 2)); setError(''); } catch (err) { setError(String(err)); } }}>Format</button><button className="btn" onClick={() => { try { setOutput(JSON.stringify(JSON.parse(input))); setError(''); } catch (err) { setError(String(err)); } }}>Minify</button></div></Card>;
}

function Base64Tool() {
  const [input, setInput] = useState('NEXORA');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const encode = () => { try { const bytes = new TextEncoder().encode(input); setOutput(btoa(String.fromCharCode(...bytes))); setError(''); } catch (err) { setError(String(err)); } };
  const decode = () => { try { const binary = atob(input); const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0)); setOutput(new TextDecoder().decode(bytes)); setError(''); } catch (err) { setError(String(err)); } };
  return <Card><SectionTitle title="Base64 Encoder / Decoder" />{error && <ErrorBox message={error} />}<Field label="Input"><textarea className="input min-h-32" value={input} onChange={(e) => setInput(e.target.value)} /></Field><div className="mt-3 flex gap-2"><button className="btn btn-primary" onClick={encode}>Encode</button><button className="btn" onClick={decode}>Decode</button></div>{output && <pre className="glass-soft mt-4 whitespace-pre-wrap break-all p-4">{output}</pre>}</Card>;
}

function TimestampTool() {
  const [seconds, setSeconds] = useState(String(Math.floor(Date.now() / 1000)));
  const date = new Date(Number(seconds) * 1000);
  return <Card><SectionTitle title="Unix Timestamp Converter" /><Field label="Unix seconds"><input className="input" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></Field><div className="glass-soft mt-4 p-4"><p><strong>Lokal:</strong> {Number.isNaN(date.getTime()) ? 'Tidak valid' : date.toLocaleString('id-ID')}</p><p><strong>UTC:</strong> {Number.isNaN(date.getTime()) ? 'Tidak valid' : date.toISOString()}</p><button className="btn mt-3" onClick={() => setSeconds(String(Math.floor(Date.now() / 1000)))}>Gunakan sekarang</button></div></Card>;
}

function TextTools() {
  const [text, setText] = useState('');
  const stats = useMemo(() => ({ chars: text.length, words: text.trim() ? text.trim().split(/\s+/).length : 0, lines: text ? text.split('\n').length : 0 }), [text]);
  return <Card><SectionTitle title="Text Tools" /><Field label="Teks"><textarea className="input min-h-48" value={text} onChange={(e) => setText(e.target.value)} /></Field><div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={() => setText(text.toUpperCase())}>UPPERCASE</button><button className="btn" onClick={() => setText(text.toLowerCase())}>lowercase</button><button className="btn" onClick={() => setText(text.trim().replace(/\s+/g, ' '))}>Rapikan spasi</button><button className="btn" onClick={() => setText(text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}>Slug</button></div><p className="muted mt-4">{stats.chars} karakter • {stats.words} kata • {stats.lines} baris</p></Card>;
}

function NetworkInfo() {
  const connection = (navigator as any).connection;
  return <Card><SectionTitle title="Network Information" subtitle="Info dari browser/WebView perangkat; tidak ada request eksternal." /><div className="grid gap-3 md:grid-cols-2"><Metric label="Online" value={navigator.onLine ? 'Ya' : 'Tidak'} /><Metric label="Effective type" value={connection?.effectiveType ?? 'Tidak tersedia'} /><Metric label="Downlink" value={connection?.downlink ? `${connection.downlink} Mbps` : 'Tidak tersedia'} /><Metric label="RTT" value={connection?.rtt ? `${connection.rtt} ms` : 'Tidak tersedia'} /><Metric label="Timezone" value={Intl.DateTimeFormat().resolvedOptions().timeZone} /><Metric label="Bahasa" value={navigator.language} /></div><p className="muted mt-4 break-all text-sm">User agent: {navigator.userAgent}</p></Card>;
}

function NetworkDiagnostic() {
  const [host, setHost] = useState('example.com');
  const [port, setPort] = useState('443');
  const [result, setResult] = useState<NetworkDiagnosticResult | null>(null);
  const [error, setError] = useState('');
  const run = async () => { try { setError(''); setResult(await api.networkDiagnose(host, Number(port))); } catch (err) { setError(String(err)); } };
  return <Card><SectionTitle title="Network Diagnostic" subtitle="DNS A/AAAA dari resolver perangkat, TCP port checker, HTTPS, dan tanggal kedaluwarsa sertifikat TLS untuk port 443." />{error && <ErrorBox message={error} />}<div className="grid gap-3 md:grid-cols-[1fr_160px_auto]"><Field label="Host / domain"><input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="example.com" /></Field><Field label="Port TCP"><input className="input" type="number" value={port} onChange={(e) => setPort(e.target.value)} /></Field><div className="flex items-end"><button className="btn btn-primary" onClick={run}>Cek</button></div></div>{result && <div className="mt-4 grid gap-3 md:grid-cols-2"><Metric label="Target" value={result.target} /><Metric label="TCP" value={result.tcp_open ? `Terbuka • ${result.tcp_latency_ms ?? '—'} ms` : 'Tertutup / gagal'} /><Metric label="DNS" value={result.dns_addresses.join(', ')} /><Metric label="HTTPS" value={result.https_ok === null ? 'Tidak dicek' : result.https_ok ? `OK • HTTP ${result.http_status ?? '—'}` : 'Gagal'} /><Metric label="TLS verified" value={result.tls_verified === null ? 'Tidak dicek' : result.tls_verified ? 'Terverifikasi' : 'Tidak terverifikasi'} /><Metric label="SSL expiry" value={result.cert_not_after ? `${new Date(result.cert_not_after).toLocaleString('id-ID')} • ${result.cert_days_remaining ?? '—'} hari` : 'Tidak terbaca'} /><Metric label="Cert subject" value={result.cert_subject ?? '—'} /><Metric label="Cert issuer" value={result.cert_issuer ?? '—'} />{result.cert_error && <div className="glass-soft p-3 md:col-span-2"><p className="faint text-xs font-bold uppercase">Catatan sertifikat</p><p className="mt-1">{result.cert_error}</p></div>}<div className="glass-soft p-3 md:col-span-2"><p className="faint text-xs font-bold uppercase">Pesan</p><p className="mt-1">{result.message}</p><p className="faint mt-1 text-xs">Dicek {new Date(result.checked_at).toLocaleString('id-ID')}</p></div></div>}</Card>;
}

function PortScan() {
  const [host, setHost] = useState('127.0.0.1');
  const [ports, setPorts] = useState('common');
  const [result, setResult] = useState<PortScanResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const run = async () => { setLoading(true); try { setError(''); setResult(await api.portScan(host, ports)); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  return <Card><SectionTitle title="Port Scan gaya nmap" subtitle="TCP connect scan dari Rust dengan service guess dan banner singkat. Binary nmap tidak dibundel karena batas eksekusi Android non-root; gunakan hanya pada host milikmu atau yang memberi izin." />{error && <ErrorBox message={error} />}<div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"><Field label="Host / IP"><input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.1 atau example.com" /></Field><Field label="Port: common / 22,80,443 / 8000-8010"><input className="input" value={ports} onChange={(e) => setPorts(e.target.value)} /></Field><div className="flex items-end"><button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Scan…' : 'Scan'}</button></div></div>{result && <div className="mt-4 space-y-3"><div className="grid gap-3 md:grid-cols-3"><Metric label="Host" value={result.host} /><Metric label="IP" value={result.ip} /><Metric label="Port terbuka" value={String(result.open_count)} /></div><div className="space-y-2">{result.ports.map((item) => <div key={item.port} className="glass-soft flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"><span className="min-w-0"><strong>{item.port}/{item.service}</strong><span className="muted block break-words text-xs [overflow-wrap:anywhere]">{item.banner ?? 'banner tidak tersedia'}</span></span><span className={`chip ${item.state === 'open' ? '!text-[var(--success)]' : ''}`}>{item.state}{item.latency_ms !== null ? ` • ${item.latency_ms} ms` : ''}</span></div>)}</div><p className="muted break-words text-sm [overflow-wrap:anywhere]">{result.note} Dicek {new Date(result.scanned_at).toLocaleString('id-ID')}.</p></div>}</Card>;
}

function WifiAnalyzer() {
  const [result, setResult] = useState<WifiAnalysisResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 5;
  const networks = result?.networks ?? [];
  const pageCount = Math.max(1, Math.ceil(networks.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleNetworks = networks.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const run = async () => { setLoading(true); setPage(0); try { setError(''); setResult(await api.wifiAnalyze()); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  const current = result?.current;
  return <Card><SectionTitle title="WiFi Analyzer" subtitle="Scan jaringan WiFi sekitar, detail koneksi saat ini, sinyal/channel, dan rekomendasi channel longgar. Android membatasi scan WiFi dan butuh izin lokasi untuk SSID/scan." />{error && <ErrorBox message={error} />}<button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Scan WiFi…' : 'Scan WiFi'}</button>{result && <div className="mt-4 space-y-4"><div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Status</p><p className="mt-1 break-words [overflow-wrap:anywhere]">{result.message}</p><div className="mt-2 flex flex-wrap gap-2"><StatusPill tone={result.wifi_enabled ? 'success' : 'warning'}>{result.wifi_enabled ? 'WiFi nyala' : 'WiFi mati'}</StatusPill><StatusPill tone={result.permission_granted ? 'success' : 'warning'}>{result.permission_granted ? 'Izin lokasi OK' : 'Izin lokasi belum'}</StatusPill>{result.scan_throttled && <StatusPill tone="warning">Scan dibatasi Android</StatusPill>}</div></div>{current && <div className="grid gap-3 md:grid-cols-2"><Metric label="SSID terhubung" value={current.ssid ?? 'Tidak terbaca'} /><Metric label="BSSID" value={current.bssid ?? '—'} /><Metric label="Sinyal" value={current.rssi !== null ? `${current.rssi} dBm • ${current.signal_percent ?? '—'}%` : '—'} /><Metric label="Channel" value={current.channel !== null ? `${current.band ?? ''} ch ${current.channel} • ${current.frequency_mhz ?? '—'} MHz` : '—'} /><Metric label="Link speed" value={current.link_speed_mbps !== null ? `${current.link_speed_mbps} Mbps` : '—'} /><Metric label="IP / Gateway" value={`${current.ip_address ?? '—'} / ${current.gateway ?? '—'}`} /><Metric label="DNS" value={current.dns_servers.join(', ') || '—'} /><Metric label="Netmask" value={current.netmask ?? '—'} /></div>}<div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Rekomendasi channel</p><div className="mt-2 space-y-1">{result.recommendations.map((item) => <p key={item} className="break-words text-sm [overflow-wrap:anywhere]">{item}</p>)}</div><div className="mt-3 flex flex-wrap gap-2">{result.channel_scores.map((item) => <span key={`${item.band}-${item.channel}`} className="chip">{item.band} ch {item.channel}: skor {item.score.toFixed(1)} • {item.network_count} AP</span>)}</div></div><div className="space-y-2">{visibleNetworks.map((item) => <div key={`${item.bssid}-${item.frequency_mhz}`} className="glass-soft p-3"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><span className="min-w-0"><strong className="break-words [overflow-wrap:anywhere]">{item.ssid || '(SSID tersembunyi)'}</strong><span className="muted block break-words text-xs [overflow-wrap:anywhere]">{item.bssid} • {item.band ?? 'band ?'} ch {item.channel ?? '?'} • {item.frequency_mhz} MHz • {item.channel_width} • {item.security}</span></span><span className="chip">{item.rssi} dBm • {item.signal_percent}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-[rgba(255,255,255,.08)]"><div className="h-full rounded-full" style={{ width: `${item.signal_percent}%`, background: 'var(--accent)' }} /></div><p className="faint mt-2 break-words text-xs [overflow-wrap:anywhere]">Umur scan {item.age_seconds} dtk • {item.capabilities}</p></div>)}{!networks.length && <p className="muted text-sm">Belum ada jaringan WiFi terbaca.</p>}</div>{networks.length > 0 && <div className="flex items-center justify-between gap-3"><button className="btn" disabled={safePage <= 0} onClick={() => setPage(Math.max(0, safePage - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {safePage + 1} / {pageCount} • {safePage * pageSize + 1}-{Math.min(networks.length, safePage * pageSize + pageSize)} dari {networks.length}</span><button className="btn" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}>Next <ChevronRight size={16} /></button></div>}</div>}</Card>;
}

function LanDiscovery() {
  const [subnet, setSubnet] = useState('');
  const [result, setResult] = useState<LanDiscoveryResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 5;
  const devices = result?.devices ?? [];
  const pageCount = Math.max(1, Math.ceil(devices.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleDevices = devices.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const run = async () => { setLoading(true); setPage(0); try { setError(''); setResult(await api.lanDiscovery(subnet)); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  return <Card><SectionTitle title="LAN Discovery" subtitle="Scan subnet privat /24 dengan TCP connect ke port umum untuk menemukan perangkat yang merespons. Perangkat tanpa port TCP umum terbuka bisa tidak muncul; gunakan hanya pada LAN milikmu." />{error && <ErrorBox message={error} />}<div className="grid gap-3 md:grid-cols-[1fr_auto]"><Field label="Subnet privat (kosong = otomatis)"><input className="input" value={subnet} onChange={(e) => setSubnet(e.target.value)} placeholder="192.168.1.0/24" /></Field><div className="flex items-end"><button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Scan LAN…' : 'Scan LAN'}</button></div></div>{result && <div className="mt-4 space-y-3"><div className="grid gap-3 md:grid-cols-3"><Metric label="Subnet" value={result.subnet} /><Metric label="IP lokal" value={result.local_ip ?? '—'} /><Metric label="Perangkat" value={String(result.devices.length)} /></div><div className="space-y-2">{visibleDevices.map((item) => <div key={item.ip} className="glass-soft p-3"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><span className="min-w-0"><strong>{item.ip}</strong><span className="muted block text-xs">{item.label}{item.latency_ms !== null ? ` • ${item.latency_ms} ms` : ''}</span></span><span className="chip">{item.open_ports.length} port</span></div><div className="mt-2 flex flex-wrap gap-2">{item.open_ports.map((port) => <span key={port.port} className="chip">{port.port}/{port.service}</span>)}</div></div>)}{!devices.length && <p className="muted text-sm">Tidak ada perangkat dengan port TCP umum terbuka yang merespons.</p>}</div>{devices.length > 0 && <div className="flex items-center justify-between gap-3"><button className="btn" disabled={safePage <= 0} onClick={() => setPage(Math.max(0, safePage - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {safePage + 1} / {pageCount} • {safePage * pageSize + 1}-{Math.min(devices.length, safePage * pageSize + pageSize)} dari {devices.length}</span><button className="btn" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}>Next <ChevronRight size={16} /></button></div>}<p className="muted break-words text-sm [overflow-wrap:anywhere]">{result.note} Gateway dugaan: {result.gateway_hint ?? '—'}. Dicek {new Date(result.scanned_at).toLocaleString('id-ID')}.</p></div>}</Card>;
}

function useAnimatedNumber(value: number | null, duration = 950) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (value === null) { setDisplay(0); return; }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return display;
}

function SpeedTest() {
  const [result, setResult] = useState<SpeedTestResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const animatedDownload = useAnimatedNumber(result?.download_mbps ?? null);
  const animatedUpload = useAnimatedNumber(result?.upload_mbps ?? null, 800);
  const run = async () => { setLoading(true); setResult(null); try { setError(''); setResult(await api.speedTest()); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  const fmt = (value: number | null, suffix = 'Mbps') => value === null ? '—' : `${value.toFixed(2)} ${suffix}`;
  const downloadAngle = result?.download_mbps ? Math.min(118, Math.max(-118, -118 + Math.log10(result.download_mbps + 1) * 92)) : -118;
  const maxSpeed = Math.max(result?.download_mbps ?? 0, result?.upload_mbps ?? 0, 1);
  return <Card><SectionTitle title="Speed Test" subtitle="Download/upload memakai endpoint pengukuran Cloudflare. Tes memakai sekitar 25 MB download dan 5 MB upload, jadi hati-hati di data metered." />{error && <ErrorBox message={error} />}<div className="grid gap-4 md:grid-cols-[220px_1fr] md:items-center"><div><div className="speed-gauge">{loading && <div className="speed-ring" />}<div className={`speed-needle ${loading ? 'speed-needle-sweep' : ''}`} style={loading ? undefined : { transform: `rotate(${downloadAngle}deg)` }} /></div><p className="mt-3 text-center text-3xl font-black">{loading ? '…' : result ? `${animatedDownload.toFixed(2)} Mbps` : 'Siap'}</p><p className="muted text-center text-sm">{loading ? 'Menguji latency, download, lalu upload…' : result ? 'Download' : 'Tekan mulai untuk menguji'}</p>{loading && <div className="speed-shimmer mx-auto mt-3 h-2 w-44 rounded-full bg-[rgba(170,180,197,.16)]"><span /></div>}</div><div className="space-y-3"><button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Menguji…' : 'Mulai Speed Test'}</button>{result && <div className="space-y-3"><div><div className="mb-1 flex justify-between gap-3 text-sm"><span className="muted">Download</span><strong>{animatedDownload.toFixed(2)} Mbps</strong></div><div className="h-3 overflow-hidden rounded-full bg-[rgba(255,255,255,.08)]"><div className="speed-bar h-full rounded-full" style={{ width: `${Math.min(100, ((result.download_mbps ?? 0) / maxSpeed) * 100)}%`, background: 'var(--accent)' }} /></div></div><div><div className="mb-1 flex justify-between gap-3 text-sm"><span className="muted">Upload</span><strong>{animatedUpload.toFixed(2)} Mbps</strong></div><div className="h-3 overflow-hidden rounded-full bg-[rgba(255,255,255,.08)]"><div className="speed-bar h-full rounded-full" style={{ width: `${Math.min(100, ((result.upload_mbps ?? 0) / maxSpeed) * 100)}%`, background: 'var(--info)' }} /></div></div><div className="grid gap-3 md:grid-cols-2"><Metric label="Latency" value={fmt(result.latency_ms, 'ms')} /><Metric label="Jitter" value={fmt(result.jitter_ms, 'ms')} /><Metric label="Data download" value={bytesLabel(result.download_bytes)} /><Metric label="Data upload" value={bytesLabel(result.upload_bytes)} /></div><div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Server</p><p className="mt-1 break-words [overflow-wrap:anywhere]">{result.server} • {result.message}</p><p className="faint mt-1 text-xs">Dicek {new Date(result.checked_at).toLocaleString('id-ID')}</p></div></div>}</div></div></Card>;
}

function TcpPing() {
  const [host, setHost] = useState('1.1.1.1');
  const [port, setPort] = useState('443');
  const [count, setCount] = useState('5');
  const [result, setResult] = useState<TcpPingResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const run = async () => { setLoading(true); try { setError(''); setResult(await api.tcpPing(host, Number(port), Number(count))); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  return <Card><SectionTitle title="Ping TCP" subtitle="Latency dari TCP connect berulang. Ini bukan ICMP ping, jadi port tujuan harus terbuka agar latency terbaca." />{error && <ErrorBox message={error} />}<div className="grid gap-3 md:grid-cols-[1fr_140px_140px_auto]"><Field label="Host / IP"><input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="1.1.1.1 atau 192.168.1.1" /></Field><Field label="Port"><input className="input" type="number" value={port} onChange={(e) => setPort(e.target.value)} /></Field><Field label="Jumlah"><input className="input" type="number" min={1} max={10} value={count} onChange={(e) => setCount(e.target.value)} /></Field><div className="flex items-end"><button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Ping…' : 'Ping'}</button></div></div>{result && <div className="mt-4 grid gap-3 md:grid-cols-2"><Metric label="Target" value={`${result.host}:${result.port} (${result.ip})`} /><Metric label="Berhasil" value={`${result.successes}/${result.attempts} • loss ${result.loss_percent.toFixed(1)}%`} /><Metric label="Min / Avg / Max" value={`${result.min_ms ?? '—'} / ${result.avg_ms !== null ? result.avg_ms.toFixed(1) : '—'} / ${result.max_ms ?? '—'} ms`} /><Metric label="Jitter" value={result.jitter_ms !== null ? `${result.jitter_ms.toFixed(1)} ms` : '—'} /><div className="glass-soft p-3 md:col-span-2"><p className="faint text-xs font-bold uppercase">Sampel</p><p className="mt-1 break-words [overflow-wrap:anywhere]">{result.samples_ms.length ? result.samples_ms.map((item) => `${item} ms`).join(', ') : 'Tidak ada sampel berhasil'} • {result.message}</p></div></div>}</Card>;
}

function GithubRepoSearch() {
  const [query, setQuery] = useState('telegram bot rust');
  const [language, setLanguage] = useState('');
  const [sort, setSort] = useState('stars');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<GithubSearchResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const totalPages = result ? Math.max(1, Math.ceil(Math.min(result.total_count, 1000) / result.per_page)) : 1;
  const run = async (nextPage = 1) => { setLoading(true); try { setError(''); const data = await api.githubSearchRepositories(query, sort, language, nextPage); setResult(data); setPage(data.page); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  return <Card><SectionTitle title="GitHub Repo Search" subtitle="Cari repository publik lewat GitHub REST API tanpa token. GitHub membatasi pencarian tanpa token, jadi hasil bisa kena rate limit bila terlalu sering." />{error && <ErrorBox message={error} />}<div className="grid gap-3 md:grid-cols-[1fr_160px_180px_auto]"><Field label="Keyword"><input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="telegram bot rust" /></Field><Field label="Bahasa (opsional)"><input className="input" value={language} onChange={(e) => setLanguage(e.target.value)} placeholder="Rust" /></Field><Field label="Urutkan"><select className="input" value={sort} onChange={(e) => setSort(e.target.value)}><option value="stars">Stars</option><option value="forks">Forks</option><option value="updated">Terbaru update</option><option value="best">Best match</option></select></Field><div className="flex items-end"><button className="btn btn-primary" disabled={loading} onClick={() => run(1)}>{loading ? 'Mencari…' : 'Cari'}</button></div></div>{result && <div className="mt-4 space-y-3"><div className="grid gap-3 md:grid-cols-3"><Metric label="Total hasil" value={String(result.total_count)} /><Metric label="Halaman" value={`${result.page} / ${totalPages}`} /><Metric label="Sort" value={result.sort} /></div><div className="space-y-2">{result.repos.map((repo) => <div key={repo.full_name} className="glass-soft p-3"><div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><span className="min-w-0"><strong className="break-words [overflow-wrap:anywhere]">{repo.full_name}</strong><span className="muted block break-words text-sm [overflow-wrap:anywhere]">{repo.description ?? 'Tidak ada deskripsi'}</span></span><span className="chip">★ {repo.stars}</span></div><div className="mt-2 flex flex-wrap gap-2"><span className="chip">{repo.language ?? 'Bahasa ?'}</span><span className="chip">Fork {repo.forks}</span><span className="chip">Issue {repo.open_issues}</span><span className="chip">Update {new Date(repo.updated_at).toLocaleDateString('id-ID')}</span></div><div className="mt-3 flex flex-wrap gap-2"><a className="btn btn-primary" href={repo.html_url} target="_blank" rel="noreferrer">Buka GitHub</a><button className="btn" onClick={() => navigator.clipboard?.writeText(repo.html_url)}>Copy URL</button></div></div>)}{!result.repos.length && <p className="muted text-sm">Tidak ada repository yang cocok.</p>}</div><div className="flex items-center justify-between gap-3"><button className="btn" disabled={loading || page <= 1} onClick={() => run(Math.max(1, page - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {page} / {totalPages} • {result.repos.length} repo</span><button className="btn" disabled={loading || page >= totalPages} onClick={() => run(Math.min(totalPages, page + 1))}>Next <ChevronRight size={16} /></button></div><p className="faint text-xs">Sumber: {result.source} • query {result.query} • diambil {new Date(result.fetched_at).toLocaleString('id-ID')}{result.incomplete_results ? ' • hasil GitHub tidak lengkap' : ''}</p></div>}</Card>;
}

function AntiFakeGps() {
  const [result, setResult] = useState<LocationIntegrityResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const run = async () => { setLoading(true); try { setError(''); setResult(await api.locationIntegrity()); } catch (err) { setError(String(err)); } finally { setLoading(false); } };
  const statusLabel = result?.status === 'mock_detected' ? 'Mock terdeteksi' : result?.status === 'no_mock_detected' ? 'Tidak terdeteksi mock' : result?.status === 'permission_requested' ? 'Izin diminta' : result?.status === 'unavailable' ? 'Lokasi belum tersedia' : 'Belum dicek';
  const statusTone = result?.status === 'mock_detected' ? 'error' : result?.status === 'no_mock_detected' ? 'success' : 'warning';
  return <Card><SectionTitle title="Anti Fake GPS" subtitle="NEXORA memeriksa flag mock location Android saat aplikasi dibuka. Jika fake GPS terdeteksi, NEXORA menolak masuk dan meminta fake GPS dimatikan. Ini hanya menjaga NEXORA, bukan aplikasi lain." action={<StatusPill tone={statusTone}>{statusLabel}</StatusPill>} />{error && <ErrorBox message={error} />}<button className="btn btn-primary" disabled={loading} onClick={run}>{loading ? 'Mengecek…' : 'Cek integritas lokasi'}</button>{result && <div className="mt-4 grid gap-3 md:grid-cols-2"><Metric label="Status" value={statusLabel} /><Metric label="Izin lokasi" value={result.permission_granted ? 'Diberikan' : 'Belum'} /><Metric label="Provider" value={result.provider ?? '—'} /><Metric label="Akurasi" value={result.accuracy_m !== null && result.accuracy_m !== undefined ? `${result.accuracy_m.toFixed(1)} m` : '—'} /><Metric label="Umur lokasi" value={result.age_seconds !== undefined ? `${result.age_seconds} detik` : '—'} /><Metric label="Mock flag" value={result.is_mock === undefined ? '—' : result.is_mock ? 'Ya' : 'Tidak'} /><Metric label="Koordinat" value={result.latitude !== undefined && result.longitude !== undefined ? `${result.latitude.toFixed(5)}, ${result.longitude.toFixed(5)}` : '—'} /><Metric label="Waktu lokasi" value={result.time_ms ? new Date(result.time_ms).toLocaleString('id-ID') : '—'} /><div className="glass-soft p-3 md:col-span-2"><p className="faint text-xs font-bold uppercase">Pesan</p><p className="mt-1 break-words [overflow-wrap:anywhere]">{result.message}</p>{result.mock_apps?.length ? <p className="muted mt-2 break-words text-sm [overflow-wrap:anywhere]">Aplikasi terlihat dengan izin mock location: {result.mock_apps.join(', ')}</p> : <p className="muted mt-2 text-sm">Tidak ada aplikasi terlihat dengan izin mock location dari daftar yang bisa dibaca Android untuk NEXORA.</p>}</div></div>}<p className="muted mt-3 text-sm">Bila status izin diminta, setujui dialog Android lalu tekan cek lagi. Bila lokasi belum tersedia, nyalakan GPS dan buka aplikasi peta sebentar agar Android punya lokasi terakhir.</p></Card>;
}

function QrTools() {
  const [text, setText] = useState('https://example.com');
  const [dataUrl, setDataUrl] = useState('');
  const [decoded, setDecoded] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const generate = async () => { try { setDataUrl(await QRCode.toDataURL(text, { width: 320, margin: 2, color: { dark: '#080B12', light: '#F5F7FA' } })); setError(''); } catch (err) { setError(String(err)); } };
  const decodeFile = async (file: File) => {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia');
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(image.data, image.width, image.height);
    setDecoded(result?.data ?? 'QR tidak ditemukan pada gambar.');
  };
  return <Card><SectionTitle title="QR Generator & Reader" subtitle="Reader memakai gambar yang dipilih pengguna; kamera langsung bergantung izin WebView." />{error && <ErrorBox message={error} />}<div className="grid gap-4 lg:grid-cols-2"><div><Field label="Isi QR"><textarea className="input min-h-28" value={text} onChange={(e) => setText(e.target.value)} /></Field><button className="btn btn-primary mt-3" onClick={generate}>Generate QR</button>{dataUrl && <img className="mt-4 h-56 w-56 rounded-2xl bg-white p-2" src={dataUrl} alt="QR code" />}</div><div><Field label="Baca QR dari gambar"><input ref={fileRef} className="input" type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) decodeFile(file).catch((err) => setError(String(err))); }} /></Field>{decoded && <p className="glass-soft mt-4 break-all p-4">{decoded}</p>}</div></div></Card>;
}

function OcrDocuments() {
  const [mode, setMode] = useState<'auto' | 'text' | 'ocr'>('auto');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<DocumentExtractResult | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const extract = async (file: File) => {
    setLoading(true); setError(''); setMessage(''); setResult(null); setFileName(file.name);
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('File maksimal 25 MB untuk ekstraksi lokal.');
      const buffer = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let index = 0; index < buffer.length; index += 8192) binary += String.fromCharCode(...buffer.subarray(index, index + 8192));
      const extracted = await api.extractDocumentText(file.name, btoa(binary), mode);
      setResult(extracted);
      setMessage('Ekstraksi selesai.');
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };
  const saveNote = async () => {
    if (!result) return;
    try {
      await api.saveNote({ id: null, title: `OCR ${result.file_name}`, body: result.text, folder: 'OCR', tags: ['ocr', result.format.toLowerCase()], pinned: false, archived: false });
      setMessage('Hasil disimpan ke Catatan folder OCR.');
      setError('');
    } catch (err) {
      setError(String(err));
    }
  };
  return <Card><SectionTitle title="OCR & Ekstraksi Dokumen" subtitle="Proses lokal di perangkat. PDF memakai text layer dulu lalu OCR scan bila kosong; gambar memakai OCR ML Kit Latin/Indonesia. DOCX/PPTX/XLSX/ODF/EPUB diekstrak dari struktur dokumen, gambar tertanam bisa di-OCR pada mode OCR. Format lama .doc/.ppt/.xls biner perlu disimpan ulang sebagai format modern atau PDF." />{error && <ErrorBox message={error} />}{message && <SuccessBox message={message} />}<div className="grid gap-3 md:grid-cols-[1fr_220px]"><Field label="Pilih file (maks 25 MB)"><input className="input" type="file" accept="image/*,.pdf,.docx,.pptx,.xlsx,.odt,.ods,.odp,.epub,.txt,.md,.csv,.tsv,.json,.xml,.html,.htm,.rtf,.zip,.log,.yaml,.yml,.toml,.ini" onChange={(e) => { const file = e.target.files?.[0]; if (file) extract(file); }} /></Field><Field label="Mode"><select className="input" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="auto">Otomatis</option><option value="text">Teks saja</option><option value="ocr">OCR paksa</option></select></Field></div><p className="muted mt-3 text-sm">Didukung: JPG/PNG/WebP/GIF/BMP, PDF, DOCX, PPTX, XLSX, ODT, ODS, ODP, EPUB, TXT, MD, CSV, JSON, XML, HTML, RTF, dan ZIP berisi dokumen. OCR PDF dibatasi 20 halaman pertama agar proses tetap ringan.</p>{loading && <p className="glass-soft mt-4 p-4">Memproses {fileName}…</p>}{result && <div className="mt-4 space-y-3"><div className="grid gap-3 md:grid-cols-4"><Metric label="Format" value={result.format} /><Metric label="Metode" value={result.method} /><Metric label="Kata" value={String(result.word_count)} /><Metric label="Bagian" value={String(result.sections)} /></div>{result.warnings.map((warning) => <p key={warning} className="glass-soft p-3 text-sm text-[var(--warning)]">{warning}</p>)}<Field label="Hasil teks"><textarea className="input min-h-72" value={result.text} readOnly /></Field><div className="flex flex-wrap gap-2"><button className="btn" disabled={!result.text} onClick={() => navigator.clipboard?.writeText(result.text).then(() => setMessage('Hasil disalin.')).catch((err) => setError(String(err)))}>Copy hasil</button><button className="btn btn-primary" disabled={!result.text} onClick={saveNote}>Simpan ke Catatan</button></div></div>}</Card>;
}

function wrapDiagramText(value: string, maxChars: number) {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) { lines.push(current); current = word; } else current = next;
  }
  if (current) lines.push(current);
  return lines.slice(0, 5);
}

function downloadTextFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function PdfDiagram() {
  const [fileName, setFileName] = useState('');
  const [extracted, setExtracted] = useState<DocumentExtractResult | null>(null);
  const [diagram, setDiagram] = useState<PdfDiagramResult | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => {
    if (!diagram) return null;
    const rootLines = wrapDiagramText(diagram.title, 34);
    const rootHeight = rootLines.length * 19 + 34;
    let y = 24 + rootHeight + 58;
    const sections = diagram.sections.map((section) => {
      const titleLines = wrapDiagramText(section.title, 25);
      const keywordLine = section.keywords.length ? section.keywords.join(' • ') : '';
      const sectionHeight = Math.max(64, titleLines.length * 17 + (keywordLine ? 24 : 0) + 28);
      const points = section.points.map((point) => {
        const lines = wrapDiagramText(point, 44);
        return { text: point, lines, height: lines.length * 16 + 28 };
      });
      const pointsHeight = points.reduce((sum, point) => sum + point.height, 0) + Math.max(0, points.length - 1) * 12;
      const blockHeight = Math.max(sectionHeight, pointsHeight);
      const currentY = y;
      let pointY = currentY;
      const positionedPoints = points.map((point) => { const item = { ...point, y: pointY }; pointY += point.height + 12; return item; });
      y += blockHeight + 34;
      return { ...section, titleLines, keywordLine, y: currentY, height: sectionHeight, blockHeight, points: positionedPoints };
    });
    return { rootLines, rootHeight, sections, height: y + 10 };
  }, [diagram]);
  const build = async (file: File) => {
    setLoading(true); setError(''); setMessage(''); setExtracted(null); setDiagram(null); setFileName(file.name);
    try {
      if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Pilih file PDF.');
      if (file.size > 25 * 1024 * 1024) throw new Error('PDF maksimal 25 MB untuk proses lokal.');
      const buffer = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let index = 0; index < buffer.length; index += 8192) binary += String.fromCharCode(...buffer.subarray(index, index + 8192));
      const result = await api.extractDocumentText(file.name, btoa(binary), 'auto');
      setExtracted(result);
      const built = await api.buildPdfDiagram(result.file_name, result.text);
      setDiagram(built);
      setMessage('Diagram PDF selesai dibuat lokal.');
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };
  const saveNote = async () => {
    if (!diagram) return;
    try {
      const body = `${diagram.summary}\n\nKata kunci: ${diagram.keywords.join(', ')}\n\n${diagram.sections.map((section) => `## ${section.title}\n${section.points.map((point) => `- ${point}`).join('\n')}`).join('\n\n')}\n\n\`\`\`mermaid\n${diagram.mermaid}\n\`\`\``;
      await api.saveNote({ id: null, title: `Diagram ${diagram.title}`, body, folder: 'PDF Diagram', tags: ['pdf', 'diagram'], pinned: false, archived: false });
      setMessage('Diagram disimpan ke Catatan folder PDF Diagram.');
      setError('');
    } catch (err) { setError(String(err)); }
  };
  const downloadSvg = () => {
    if (!svgRef.current || !diagram) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    downloadTextFile(`${diagram.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'pdf-diagram'}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml');
  };
  return <Card><SectionTitle title="PDF Diagram" subtitle="Rangkum PDF jadi diagram lokal seperti peta struktur dokumen: judul di tengah atas, cabang bagian, lalu poin penting tiap bagian. PDF scan memakai OCR yang sama dengan OCR & Dokumen." />{error && <ErrorBox message={error} />}{message && <SuccessBox message={message} />}<Field label="Pilih PDF (maks 25 MB)"><input className="input" type="file" accept=".pdf,application/pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) build(file); }} /></Field>{loading && <p className="glass-soft mt-4 p-4">Membaca dan membuat diagram {fileName}…</p>}{extracted && <div className="mt-4 grid gap-3 md:grid-cols-4"><Metric label="Metode" value={extracted.method} /><Metric label="Kata" value={String(extracted.word_count)} /><Metric label="Bagian teks" value={String(extracted.sections)} /><Metric label="Node diagram" value={diagram ? String(diagram.node_count) : '—'} /></div>}{extracted?.warnings.map((warning) => <p key={warning} className="glass-soft mt-3 p-3 text-sm text-[var(--warning)]">{warning}</p>)}{diagram && layout && <div className="mt-4 space-y-4"><div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">Ringkasan</p><p className="mt-1 break-words [overflow-wrap:anywhere]">{diagram.summary}</p><div className="mt-2 flex flex-wrap gap-2">{diagram.keywords.map((keyword) => <span key={keyword} className="chip">{keyword}</span>)}</div></div><div className="overflow-x-auto rounded-3xl border border-[var(--border)] bg-[rgba(8,11,18,.55)] p-2"><svg ref={svgRef} viewBox={`0 0 760 ${layout.height}`} width="760" height={layout.height} className="min-w-[760px]" role="img" aria-label={`Diagram ${diagram.title}`}><defs><marker id="pdf-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#FF951E" /></marker></defs><rect x="230" y="24" width="300" height={layout.rootHeight} rx="20" fill="rgba(255,121,0,.18)" stroke="#FF951E" strokeWidth="2" /><text x="380" y={24 + 28} textAnchor="middle" fill="#F5F7FA" fontSize="16" fontWeight="800">{layout.rootLines.map((line, index) => <tspan key={index} x="380" dy={index === 0 ? 0 : 19}>{line}</tspan>)}</text>{layout.sections.map((section) => <g key={section.title}><path d={`M380 ${24 + layout.rootHeight} C380 ${section.y - 24}, 160 ${section.y - 24}, 160 ${section.y}`} fill="none" stroke="#FF951E" strokeWidth="2" markerEnd="url(#pdf-arrow)" /><rect x="40" y={section.y} width="240" height={section.height} rx="18" fill="rgba(25,32,46,.95)" stroke="#FF951E" strokeWidth="1.5" /><text x="56" y={section.y + 27} fill="#F5F7FA" fontSize="14" fontWeight="800">{section.titleLines.map((line, index) => <tspan key={index} x="56" dy={index === 0 ? 0 : 17}>{line}</tspan>)}</text>{section.keywordLine && <text x="56" y={section.y + section.height - 12} fill="#AAB4C5" fontSize="10">{section.keywordLine}</text>}{section.points.map((point) => <g key={point.text}><path d={`M280 ${section.y + section.height / 2} C320 ${section.y + section.height / 2}, 320 ${point.y + point.height / 2}, 360 ${point.y + point.height / 2}`} fill="none" stroke="#55A8FF" strokeWidth="1.6" markerEnd="url(#pdf-arrow)" /><rect x="360" y={point.y} width="360" height={point.height} rx="16" fill="rgba(18,25,39,.95)" stroke="#55A8FF" strokeWidth="1.2" /><text x="376" y={point.y + 24} fill="#F5F7FA" fontSize="12">{point.lines.map((line, index) => <tspan key={index} x="376" dy={index === 0 ? 0 : 16}>{line}</tspan>)}</text></g>)}</g>)}</svg></div><div className="flex flex-wrap gap-2"><button className="btn" onClick={() => navigator.clipboard?.writeText(diagram.mermaid).then(() => setMessage('Mermaid disalin.')).catch((err) => setError(String(err)))}>Copy Mermaid</button><button className="btn" onClick={() => downloadTextFile('pdf-diagram.mmd', diagram.mermaid, 'text/plain')}>Download Mermaid</button><button className="btn" onClick={downloadSvg}>Download SVG</button><button className="btn btn-primary" onClick={saveNote}>Simpan ke Catatan</button></div><Field label="Mermaid"><textarea className="input min-h-48 font-mono text-xs" value={diagram.mermaid} readOnly /></Field></div>}</Card>;
}

function FileInfo() {
  const [info, setInfo] = useState<{ name: string; size: number; type: string; modified: string; sha256: string } | null>(null);
  const [error, setError] = useState('');
  const inspect = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    setInfo({ name: file.name, size: file.size, type: file.type || 'Tidak diketahui', modified: new Date(file.lastModified).toLocaleString('id-ID'), sha256 });
  };
  return <Card><SectionTitle title="File Information Viewer" subtitle="Hash dihitung lokal dengan WebCrypto." />{error && <ErrorBox message={error} />}<Field label="Pilih file"><input className="input" type="file" onChange={(e) => { const file = e.target.files?.[0]; if (file) inspect(file).catch((err) => setError(String(err))); }} /></Field>{info && <div className="mt-4 grid gap-3 md:grid-cols-2"><Metric label="Nama" value={info.name} /><Metric label="Ukuran" value={bytesLabel(info.size)} /><Metric label="Tipe" value={info.type} /><Metric label="Modified" value={info.modified} /><div className="glass-soft p-3 md:col-span-2"><p className="faint text-xs font-bold uppercase">SHA-256</p><code className="break-all text-xs">{info.sha256}</code></div></div>}</Card>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 break-words font-extrabold">{value}</p></div>;
}
