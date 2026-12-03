import { useEffect, useMemo, useState } from 'react';
import { MapPin, RefreshCw, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { EarthquakeRecord } from '../lib/types';
import { formatDateTime, formatNumber, timeAgo } from '../lib/utils';
import { Card, EmptyState, ErrorBox, Field, Loading, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function EarthquakePage() {
  const [records, setRecords] = useState<EarthquakeRecord[]>([]);
  const [selected, setSelected] = useState<EarthquakeRecord | null>(null);
  const [query, setQuery] = useState('');
  const [minMagnitude, setMinMagnitude] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [location, setLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    const list = await api.listEarthquakes(query || undefined, minMagnitude ? Number(minMagnitude) : undefined);
    setRecords(list);
    if (!selected && list[0]) setSelected(list[0]);
  };
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);

  const refresh = async () => {
    setLoading(true); setError(''); setSuccess('');
    try {
      const result = await api.earthquakeRefresh();
      setRecords(result.records); setSelected(result.records[0] ?? null);
      setSuccess(`BMKG diperbarui: ${result.inserted} record baru, ${result.notifications_created} notifikasi baru.${result.errors.length ? ` Sebagian feed gagal: ${result.errors.join('; ')}` : ''}`);
    } catch (err) { setError(String(err)); } finally { setLoading(false); }
  };

  const filtered = useMemo(() => records.filter((record) => {
    const matchesQuery = !query || record.location.toLowerCase().includes(query.toLowerCase());
    const matchesMagnitude = !minMagnitude || (record.magnitude ?? 0) >= Number(minMagnitude);
    const matchesDate = !dateFilter || record.occurred_at.startsWith(dateFilter);
    return matchesQuery && matchesMagnitude && matchesDate;
  }), [records, query, minMagnitude, dateFilter]);

  useEffect(() => {
    if (location && selected?.latitude !== null && selected?.longitude !== null && selected) {
      api.earthquakeDistance(location.lat, location.lon, selected.latitude, selected.longitude).then(setDistance).catch(() => setDistance(null));
    } else setDistance(null);
  }, [location, selected]);

  const useLocation = () => {
    if (!navigator.geolocation) { setError('Geolocation tidak tersedia di perangkat ini.'); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => setLocation({ lat: position.coords.latitude, lon: position.coords.longitude }),
      (err) => setError(`Izin lokasi gagal: ${err.message}`),
      { timeout: 10000 },
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Gempa — BMKG" subtitle="Sumber resmi BMKG. Notifikasi berarti informasi baru diterbitkan BMKG, bukan jaminan peringatan dini." action={<button className="btn btn-primary" onClick={refresh}><RefreshCw size={16} /> Refresh BMKG</button>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        {loading && <Loading label="Mengambil feed BMKG" />}
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Cari lokasi"><div className="relative"><Search className="muted absolute left-3 top-3" size={16} /><input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} /></div></Field>
          <Field label="Magnitudo minimum"><input className="input" type="number" step="0.1" value={minMagnitude} onChange={(e) => setMinMagnitude(e.target.value)} /></Field>
          <Field label="Tanggal (YYYY-MM-DD)"><input className="input" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} placeholder="2026-12-03" /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={useLocation}><MapPin size={16} /> Gunakan lokasi saya</button><StatusPill tone="info">Sumber: BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)</StatusPill></div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card>
          <SectionTitle title="Riwayat Tersimpan" subtitle="Feed BMKG hanya berisi daftar terbaru; NEXORA menyimpan record yang pernah diambil untuk pencarian lokal." />
          <div className="space-y-2">
            {filtered.map((record) => <button key={record.id} className={`glass-soft w-full p-3 text-left ${selected?.id === record.id ? 'outline outline-1 outline-[var(--accent)]' : ''}`} onClick={() => setSelected(record)}>
              <div className="flex items-center justify-between gap-2"><strong>M{record.magnitude ?? '?'} — {record.location}</strong><StatusPill tone={(record.magnitude ?? 0) >= 5 ? 'warning' : 'muted'}>{record.source}</StatusPill></div>
              <p className="muted mt-1 text-sm">{formatDateTime(record.occurred_at)} • Kedalaman {record.depth_km ?? '?'} km • {record.coordinates}</p>
            </button>)}
            {!filtered.length && <EmptyState title="Tidak ada record cocok" body="Refresh BMKG atau longgarkan filter pencarian." />}
          </div>
        </Card>

        <Card>
          <SectionTitle title="Detail & Peta Koordinat" subtitle="Peta adalah plot koordinat lokal; shakemap ditampilkan bila BMKG menyediakannya." />
          {selected ? <div>
            <p className="text-3xl font-black">M{selected.magnitude ?? '?'}</p>
            <p className="mt-1 font-bold">{selected.location}</p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Metric label="Waktu" value={formatDateTime(selected.occurred_at)} />
              <Metric label="Kedalaman" value={`${selected.depth_km ?? '?'} km`} />
              <Metric label="Koordinat" value={selected.coordinates} />
              <Metric label="Jarak dari saya" value={distance === null ? 'Aktifkan lokasi' : `${formatNumber(distance, 1)} km`} />
              <Metric label="Potensi" value={selected.potential ?? 'Tidak dinyatakan BMKG'} />
              <Metric label="Dirasakan" value={selected.felt ?? 'Tidak dinyatakan BMKG'} />
            </div>
            <CoordinateMap record={selected} userLocation={location} />
            {selected.shakemap && <div className="mt-4"><p className="muted mb-2 text-sm">Shakemap BMKG</p><img className="w-full rounded-2xl border border-[var(--border)]" src={`https://data.bmkg.go.id/DataMKG/TEWS/${selected.shakemap}`} alt={`Shakemap ${selected.location}`} loading="lazy" /></div>}
            <p className="faint mt-3 text-xs">Terakhir diambil {timeAgo(selected.fetched_at)} • Sumber: BMKG</p>
          </div> : <EmptyState title="Pilih gempa" body="Detail akan muncul setelah record dipilih." />}
        </Card>
      </div>
    </div>
  );
}

function CoordinateMap({ record, userLocation }: { record: EarthquakeRecord; userLocation: { lat: number; lon: number } | null }) {
  const lat = record.latitude ?? -2.5;
  const lon = record.longitude ?? 118;
  const x = ((lon - 95) / (141 - 95)) * 100;
  const y = ((6 - lat) / (6 - -11)) * 100;
  const userX = userLocation ? ((userLocation.lon - 95) / (141 - 95)) * 100 : null;
  const userY = userLocation ? ((6 - userLocation.lat) / (6 - -11)) * 100 : null;
  return (
    <div className="relative mt-4 h-64 overflow-hidden rounded-3xl border border-[var(--border)] bg-[linear-gradient(180deg,rgba(85,168,255,.16),rgba(8,11,18,.35))]">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
        {[20, 40, 60, 80].map((v) => <g key={v}><line x1={v} x2={v} y1="0" y2="100" stroke="var(--border)" strokeWidth="0.3" /><line x1="0" x2="100" y1={v} y2={v} stroke="var(--border)" strokeWidth="0.3" /></g>)}
        <path d="M8 58 L22 52 L34 56 L46 48 L58 54 L70 50 L84 58 L92 54" fill="none" stroke="rgba(245,247,250,.35)" strokeWidth="1.2" />
        <circle cx={x} cy={y} r="3.2" fill="var(--accent)" stroke="#fff" strokeWidth="0.8" />
        {userX !== null && userY !== null && <circle cx={userX} cy={userY} r="2.4" fill="var(--info)" stroke="#fff" strokeWidth="0.8" />}
      </svg>
      <span className="chip absolute left-3 top-3">Indonesia • {lat.toFixed(2)}, {lon.toFixed(2)}</span>
      {userLocation && <span className="chip absolute bottom-3 left-3">Titik biru: lokasi saya</span>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 font-extrabold">{value}</p></div>;
}
