import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Bell, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock3, Pin, Plus, Save, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { AlarmItem, AlarmNativeStatus, AlarmSoundInfo, CalendarEvent, CalendarEventInput, CveRefresh, Note, NoteInput, NotificationItem, TaskInput, TaskItem, WorldClock } from '../lib/types';
import { previewAlarmSound } from '../lib/alarmSound';
import { addMinutes, expandRecurring, formatDateTime, renderMarkdown, toLocalInputValue } from '../lib/utils';
import { Card, EmptyState, ErrorBox, Field, Loading, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

export function TimePage() {
  const [now, setNow] = useState(new Date());
  const [clocks, setClocks] = useState<WorldClock[]>([]);
  const [label, setLabel] = useState('');
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [convertValue, setConvertValue] = useState(toLocalInputValue(new Date()));
  const [convertFrom, setConvertFrom] = useState('Asia/Jakarta');
  const [convertTo, setConvertTo] = useState('UTC');
  const [error, setError] = useState('');
  const timezones = useMemo(() => {
    const supported = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
    return supported?.length ? supported : ['UTC', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Tokyo', 'Europe/London', 'America/New_York'];
  }, []);

  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => { api.listWorldClocks().then(setClocks).catch((err) => setError(String(err))); }, []);

  const converted = useMemo(() => {
    const date = new Date(convertValue);
    if (Number.isNaN(date.getTime())) return 'Waktu tidak valid';
    return `${new Intl.DateTimeFormat('id-ID', { timeZone: convertFrom, dateStyle: 'medium', timeStyle: 'medium' }).format(date)} (${convertFrom}) → ${new Intl.DateTimeFormat('id-ID', { timeZone: convertTo, dateStyle: 'medium', timeStyle: 'medium' }).format(date)} (${convertTo})`;
  }, [convertValue, convertFrom, convertTo]);

  return (
    <div className="space-y-4">
      <Card className="text-center">
        <p className="accent text-sm font-bold">Waktu lokal perangkat</p>
        <p className="mt-2 text-6xl font-black tracking-tight">{now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
        <p className="muted mt-2">{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <AnalogClock date={now} />
        <p className="muted mt-3">UTC: {now.toISOString()}</p>
      </Card>
      {error && <ErrorBox message={error} />}
      <Card>
        <SectionTitle title="Jam Dunia" subtitle="Simpan kota/timezone favorit. Data timezone memakai Intl perangkat." />
        <div className="grid gap-3 md:grid-cols-3">
          {clocks.map((clock) => <div key={clock.id} className="glass-soft p-3"><div className="flex items-start justify-between"><div><strong>{clock.label}</strong><p className="muted text-sm">{clock.timezone}</p></div><button className="btn !px-2" onClick={async () => { await api.deleteWorldClock(clock.id); setClocks(await api.listWorldClocks()); }}><Trash2 size={15} /></button></div><p className="mt-3 text-2xl font-black">{new Intl.DateTimeFormat('id-ID', { timeZone: clock.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now)}</p><p className="muted text-sm">{new Intl.DateTimeFormat('id-ID', { timeZone: clock.timezone, weekday: 'long', day: 'numeric', month: 'short' }).format(now)}</p></div>)}
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <Field label="Label kota"><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Makassar" /></Field>
          <Field label="Timezone"><select className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>{timezones.map((tz) => <option key={tz}>{tz}</option>)}</select></Field>
          <div className="flex items-end"><button className="btn btn-primary" onClick={async () => { await api.saveWorldClock(label || timezone, timezone); setLabel(''); setClocks(await api.listWorldClocks()); }}><Plus size={16} /> Simpan</button></div>
        </div>
      </Card>
      <AlarmManager />
      <Card>
        <SectionTitle title="Konversi Waktu" subtitle="Konversi tampilan antar timezone untuk instant yang sama." />
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Waktu"><input className="input" type="datetime-local" value={convertValue} onChange={(e) => setConvertValue(e.target.value)} /></Field>
          <Field label="Dari"><select className="input" value={convertFrom} onChange={(e) => setConvertFrom(e.target.value)}>{timezones.map((tz) => <option key={tz}>{tz}</option>)}</select></Field>
          <Field label="Ke"><select className="input" value={convertTo} onChange={(e) => setConvertTo(e.target.value)}>{timezones.map((tz) => <option key={tz}>{tz}</option>)}</select></Field>
        </div>
        <p className="glass-soft mt-4 p-3 font-semibold">{converted}</p>
      </Card>
    </div>
  );
}

function AlarmManager() {
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [label, setLabel] = useState('Bangun');
  const [time, setTime] = useState('05:30');
  const [sound, setSound] = useState('digital');
  const [repeatDays, setRepeatDays] = useState('daily');
  const [pin, setPin] = useState('');
  const [pinSet, setPinSet] = useState(false);
  const [customSounds, setCustomSounds] = useState<AlarmSoundInfo[]>([]);
  const [nativeStatus, setNativeStatus] = useState<AlarmNativeStatus | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const load = async () => { setAlarms(await api.listAlarms()); setPinSet(await api.alarmPinSet()); setCustomSounds(await api.listAlarmSounds().catch(() => [])); setNativeStatus(await api.syncNativeAlarms().catch(() => null)); };
  const uploadSound = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) throw new Error('File suara maksimal 10 MB.');
    const buffer = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let index = 0; index < buffer.length; index += 8192) binary += String.fromCharCode(...buffer.subarray(index, index + 8192));
    const saved = await api.saveAlarmSound(file.name, btoa(binary));
    setSound(`file:${saved.id}`);
    setMessage(`Suara kustom ${saved.name} tersimpan.`);
    await load();
  };
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);
  const run = async (fn: () => Promise<void>) => { setError(''); setMessage(''); try { await fn(); } catch (err) { setError(String(err)); } };
  return <Card><SectionTitle title="Alarm PIN" subtitle="Alarm dijadwalkan native Android dengan notifikasi dan suara. Alarm hanya bisa dimatikan setelah PIN benar. Jika aplikasi di-force-stop, Android menghapus jadwal sampai NEXORA dibuka lagi." />{error && <ErrorBox message={error} />}{message && <SuccessBox message={message} />}{nativeStatus && <div className="glass-soft mb-3 p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>Status alarm Android</strong><button className="btn" onClick={() => run(async () => { const status = await api.requestAlarmPermissions(); setNativeStatus(status); setMessage(status.message); })}>Perbaiki izin alarm</button></div><p className="muted mt-2">{nativeStatus.message}</p><div className="mt-2 flex flex-wrap gap-2"><StatusPill tone={nativeStatus.exact_allowed ? 'success' : 'warning'}>Exact {nativeStatus.exact_allowed ? 'aktif' : 'belum'}</StatusPill><StatusPill tone={nativeStatus.notification_allowed ? 'success' : 'warning'}>Notifikasi {nativeStatus.notification_allowed ? 'aktif' : 'belum'}</StatusPill><StatusPill tone={nativeStatus.full_screen_allowed ? 'success' : 'warning'}>Full-screen {nativeStatus.full_screen_allowed ? 'aktif' : 'belum'}</StatusPill><StatusPill tone={nativeStatus.scheduled_count ? 'success' : 'muted'}>{nativeStatus.scheduled_count} terjadwal</StatusPill></div>{nativeStatus.next_trigger_at && <p className="muted mt-2">Alarm berikutnya: {new Date(nativeStatus.next_trigger_at).toLocaleString('id-ID')}</p>}</div>}<div className="grid gap-3 md:grid-cols-2"><Field label={pinSet ? 'Ganti PIN alarm (4-12 digit)' : 'Buat PIN alarm (4-12 digit)'}><input className="input" inputMode="numeric" type="password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="••••" /></Field><div className="flex items-end"><button className="btn btn-primary" disabled={pin.length < 4} onClick={() => run(async () => { await api.setAlarmPin(pin); setPin(''); setMessage('PIN alarm disimpan sebagai hash.'); await load(); })}>Simpan PIN</button></div></div><div className="mt-4 grid gap-3 md:grid-cols-4"><Field label="Label"><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></Field><Field label="Jam"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field><Field label="Suara"><select className="input" value={sound} onChange={(e) => setSound(e.target.value)}><option value="digital">Digital</option><option value="bell">Bell</option><option value="siren">Siren</option><option value="soft">Soft</option>{customSounds.map((item) => <option key={item.id} value={`file:${item.id}`}>Storage: {item.name}</option>)}</select></Field><Field label="Ulang"><select className="input" value={repeatDays} onChange={(e) => setRepeatDays(e.target.value)}><option value="daily">Setiap hari</option><option value="1,2,3,4,5">Senin-Jumat</option><option value="0,6">Akhir pekan</option></select></Field></div><div className="mt-3"><Field label="Suara kustom dari storage (mp3/wav/ogg/m4a/aac/flac, maks 10 MB)"><input className="input" type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac" onChange={(e) => { const file = e.target.files?.[0]; if (file) run(async () => uploadSound(file)); }} /></Field></div><div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={() => run(async () => { await previewAlarmSound(sound); setMessage('Tes suara diputar.'); })}>Tes suara</button><button className="btn btn-primary" onClick={() => run(async () => { if (!pinSet) throw new Error('Buat PIN alarm dulu sebelum menyimpan alarm.'); await api.saveAlarm({ label, time, sound, repeat_days: repeatDays, enabled: true }); setMessage('Alarm disimpan.'); await load(); })}><Plus size={16} /> Tambah alarm</button></div><div className="mt-4 space-y-2">{alarms.map((alarm) => <div key={alarm.id} className="glass-soft flex flex-wrap items-center justify-between gap-3 p-3"><span><strong>{alarm.time} • {alarm.label}</strong><span className="muted block text-xs">{alarm.sound} • {alarm.repeat_days === 'daily' ? 'setiap hari' : alarm.repeat_days} • {alarm.enabled ? 'aktif' : 'nonaktif'}</span></span><span className="flex gap-2"><button className="btn" onClick={() => run(async () => { await api.saveAlarm({ id: alarm.id, label: alarm.label, time: alarm.time, sound: alarm.sound, repeat_days: alarm.repeat_days, enabled: !alarm.enabled }); await load(); })}>{alarm.enabled ? 'Nonaktifkan' : 'Aktifkan'}</button><button className="btn !px-2" onClick={() => run(async () => { await api.deleteAlarm(alarm.id); await load(); })}><Trash2 size={15} /></button></span></div>)}{!alarms.length && <EmptyState title="Belum ada alarm" body="Buat PIN dulu, lalu tambah alarm dengan suara pilihan." />}</div></Card>;
}

function AnalogClock({ date }: { date: Date }) {
  const seconds = date.getSeconds() * 6;
  const minutes = date.getMinutes() * 6 + date.getSeconds() * 0.1;
  const hours = (date.getHours() % 12) * 30 + date.getMinutes() * 0.5;
  return <svg viewBox="0 0 200 200" className="mx-auto mt-5 h-44 w-44"><circle cx="100" cy="100" r="92" fill="var(--surface-2)" stroke="var(--border)" /><line x1="100" y1="100" x2="100" y2="48" stroke="var(--text)" strokeWidth="7" strokeLinecap="round" transform={`rotate(${hours} 100 100)`} /><line x1="100" y1="100" x2="100" y2="30" stroke="var(--accent-3)" strokeWidth="4" strokeLinecap="round" transform={`rotate(${minutes} 100 100)`} /><line x1="100" y1="100" x2="100" y2="24" stroke="var(--error)" strokeWidth="2" strokeLinecap="round" transform={`rotate(${seconds} 100 100)`} /><circle cx="100" cy="100" r="7" fill="var(--accent)" /></svg>;
}

const emptyEvent = (): CalendarEventInput => ({ id: null, title: '', description: '', category: 'Personal', color: '#FF7900', starts_at: new Date().toISOString(), ends_at: addMinutes(new Date(), 60).toISOString(), recurrence: 'none', reminder_minutes: 15 });

export function CalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [form, setForm] = useState<CalendarEventInput>(emptyEvent());
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [anchor, setAnchor] = useState(new Date());
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const load = async () => setEvents(await api.listEvents());
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);

  const occurrences = useMemo(() => events.flatMap((event) => expandRecurring(event.starts_at, event.recurrence, 12).map((date) => ({ event, date }))).sort((a, b) => a.date.getTime() - b.date.getTime()), [events]);
  const visible = occurrences.filter(({ date }) => {
    if (view === 'day') return date.toDateString() === anchor.toDateString();
    if (view === 'week') { const start = new Date(anchor); start.setDate(anchor.getDate() - anchor.getDay()); const end = new Date(start); end.setDate(start.getDate() + 7); return date >= start && date < end; }
    return date.getMonth() === anchor.getMonth() && date.getFullYear() === anchor.getFullYear();
  });
  const todayAgenda = occurrences.filter(({ date }) => date.toDateString() === new Date().toDateString());

  const save = async () => {
    setError(''); setSuccess('');
    try { await api.saveEvent(form); setForm(emptyEvent()); setSuccess('Event tersimpan offline.'); await load(); } catch (err) { setError(String(err)); }
  };

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Kalender & Jadwal" subtitle="Event lokal offline dengan kategori, warna, pengulangan, dan reminder ke pusat notifikasi." action={<div className="flex gap-2">{(['day', 'week', 'month'] as const).map((item) => <button key={item} className={`btn ${view === item ? 'btn-primary' : ''}`} onClick={() => setView(item)}>{item === 'day' ? 'Hari' : item === 'week' ? 'Minggu' : 'Bulan'}</button>)}</div>} />
        {error && <ErrorBox message={error} />}{success && <SuccessBox message={success} />}
        <div className="flex flex-wrap items-center gap-2"><button className="btn" onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1))}>←</button><strong>{anchor.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</strong><button className="btn" onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1))}>→</button><button className="btn" onClick={() => setAnchor(new Date())}>Hari ini</button></div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div><h3 className="mb-2 font-extrabold">Agenda hari ini</h3>{todayAgenda.length ? todayAgenda.map(({ event, date }) => <EventRow key={`${event.id}-${date.toISOString()}`} event={event} date={date} onEdit={() => setForm({ ...event })} onDelete={async () => { await api.deleteEvent(event.id); await load(); }} />) : <EmptyState title="Tidak ada agenda hari ini" body="Buat event baru di form bawah." />}</div>
          <div><h3 className="mb-2 font-extrabold">Tampilan {view}</h3><div className="space-y-2">{visible.map(({ event, date }) => <EventRow key={`${event.id}-${date.toISOString()}`} event={event} date={date} onEdit={() => setForm({ ...event })} onDelete={async () => { await api.deleteEvent(event.id); await load(); }} />)}{!visible.length && <p className="muted text-sm">Tidak ada event pada rentang ini.</p>}</div></div>
        </div>
      </Card>
      <Card>
        <SectionTitle title={form.id ? 'Edit Event' : 'Event Baru'} />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Judul"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Kategori"><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
          <Field label="Mulai"><input className="input" type="datetime-local" value={toLocalInputValue(new Date(form.starts_at))} onChange={(e) => setForm({ ...form, starts_at: new Date(e.target.value).toISOString() })} /></Field>
          <Field label="Selesai"><input className="input" type="datetime-local" value={toLocalInputValue(new Date(form.ends_at))} onChange={(e) => setForm({ ...form, ends_at: new Date(e.target.value).toISOString() })} /></Field>
          <Field label="Pengulangan"><select className="input" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}><option value="none">Tidak berulang</option><option value="daily">Harian</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></Field>
          <Field label="Reminder (menit)"><input className="input" type="number" value={form.reminder_minutes} onChange={(e) => setForm({ ...form, reminder_minutes: Number(e.target.value) })} /></Field>
          <Field label="Warna"><input className="input h-12" type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></Field>
          <Field label="Deskripsi"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex gap-2"><button className="btn btn-primary" onClick={save}><CalendarPlus size={16} /> Simpan event</button>{form.id && <button className="btn" onClick={() => setForm(emptyEvent())}>Batal edit</button>}</div>
      </Card>
    </div>
  );
}

function EventRow({ event, date, onEdit, onDelete }: { event: CalendarEvent; date: Date; onEdit: () => void; onDelete: () => void }) {
  return <div className="glass-soft mb-2 flex items-center justify-between gap-3 p-3"><span className="flex items-center gap-3"><span className="h-10 w-2 rounded-full" style={{ background: event.color }} /><span><strong>{event.title}</strong><span className="muted block text-sm">{formatDateTime(date.toISOString())} • {event.category} • {event.recurrence}</span></span></span><span className="flex gap-1"><button className="btn !px-2" onClick={onEdit}>Edit</button><button className="btn !px-2" onClick={onDelete}><Trash2 size={15} /></button></span></div>;
}

export function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [draft, setDraft] = useState<NoteInput>({ id: null, title: '', body: '', folder: 'Inbox', tags: [], pinned: false, archived: false });
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const saveTimer = useRef<number | undefined>(undefined);

  const load = async () => {
    const list = await api.listNotes(query || undefined, includeArchived);
    setNotes(list);
    if (!selectedId && list[0]) selectNote(list[0]);
  };
  useEffect(() => { load().catch((err) => setError(String(err))); }, [query, includeArchived]);

  const selectNote = (note: Note) => { setSelectedId(note.id); setDraft({ id: note.id, title: note.title, body: note.body, folder: note.folder, tags: note.tags, pinned: note.pinned, archived: note.archived }); setTagsText(note.tags.join(', ')); };
  const saveDraft = async (next: NoteInput) => {
    setSaving(true);
    try { const saved = await api.saveNote({ ...next, tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean) }); setSelectedId(saved.id); setDraft({ id: saved.id, title: saved.title, body: saved.body, folder: saved.folder, tags: saved.tags, pinned: saved.pinned, archived: saved.archived }); setNotes(await api.listNotes(query || undefined, includeArchived)); } catch (err) { setError(String(err)); } finally { setSaving(false); }
  };
  const updateDraft = (patch: Partial<NoteInput>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveDraft(next), 700);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card>
        <SectionTitle title="Catatan" subtitle="Local-first dengan autosave, folder, tag, pin, dan arsip." action={<button className="btn btn-primary" onClick={() => { setSelectedId(''); setDraft({ id: null, title: 'Catatan baru', body: '', folder: 'Inbox', tags: [], pinned: false, archived: false }); setTagsText(''); }}><Plus size={16} /> Baru</button>} />
        <div className="relative"><Search className="muted absolute left-3 top-3" size={16} /><input className="input pl-9" placeholder="Cari catatan" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <label className="muted mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} /> Tampilkan arsip</label>
        <div className="mt-4 space-y-2">{notes.map((note) => <button key={note.id} className={`glass-soft w-full p-3 text-left ${selectedId === note.id ? 'outline outline-1 outline-[var(--accent)]' : ''}`} onClick={() => selectNote(note)}><strong>{note.title || 'Tanpa judul'}</strong><span className="muted block text-xs">{note.folder} • {formatDateTime(note.updated_at)}{note.pinned ? ' • pinned' : ''}{note.archived ? ' • arsip' : ''}</span><span className="muted line-clamp-2 text-sm">{note.body || 'Kosong'}</span></button>)}{!notes.length && <EmptyState title="Belum ada catatan" body="Buat catatan pertama untuk mulai." />}</div>
      </Card>
      <Card>
        <SectionTitle title="Editor" subtitle={saving ? 'Menyimpan…' : 'Autosave aktif setelah berhenti mengetik.'} action={<div className="flex gap-2"><button className="btn" onClick={() => saveDraft(draft)}><Save size={16} /> Simpan</button>{draft.id && <button className="btn btn-danger" onClick={async () => { await api.deleteNote(draft.id!); setDraft({ id: null, title: '', body: '', folder: 'Inbox', tags: [], pinned: false, archived: false }); await load(); }}><Trash2 size={16} /></button>}</div>} />
        {error && <ErrorBox message={error} />}
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Judul"><input className="input" value={draft.title} onChange={(e) => updateDraft({ title: e.target.value })} /></Field>
          <Field label="Folder"><input className="input" value={draft.folder} onChange={(e) => updateDraft({ folder: e.target.value })} /></Field>
          <Field label="Tags (koma)"><input className="input" value={tagsText} onChange={(e) => { setTagsText(e.target.value); if (saveTimer.current) window.clearTimeout(saveTimer.current); saveTimer.current = window.setTimeout(() => saveDraft(draft), 700); }} /></Field>
        </div>
        <div className="mt-3 flex gap-2"><button className="btn" onClick={() => updateDraft({ pinned: !draft.pinned })}><Pin size={16} /> {draft.pinned ? 'Lepas pin' : 'Pin'}</button><button className="btn" onClick={() => updateDraft({ archived: !draft.archived })}><Archive size={16} /> {draft.archived ? 'Kembalikan' : 'Arsipkan'}</button></div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Field label="Markdown"><textarea className="input min-h-80 font-mono text-sm" value={draft.body} onChange={(e) => updateDraft({ body: e.target.value })} placeholder={'# Judul\n- poin\n**tebal**'} /></Field>
          <div><span className="muted mb-1.5 block text-xs font-bold uppercase">Preview</span><div className="glass-soft markdown-body min-h-80 p-4" dangerouslySetInnerHTML={{ __html: renderMarkdown(draft.body) }} /></div>
        </div>
      </Card>
    </div>
  );
}

export function TasksPage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [form, setForm] = useState<TaskInput>({ id: null, title: '', description: '', category: 'Personal', priority: 'normal', due_at: null, completed: false, reminder_minutes: 30 });
  const [filter, setFilter] = useState<'all' | 'today' | 'overdue' | 'done'>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const load = async () => setTasks(await api.listTasks());
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);
  const filtered = tasks.filter((task) => {
    const today = new Date().toDateString();
    const matchesFilter = filter === 'all' || (filter === 'done' ? task.completed : filter === 'today' ? task.due_at && new Date(task.due_at).toDateString() === today : task.due_at && new Date(task.due_at).getTime() < Date.now() && !task.completed);
    return matchesFilter && `${task.title} ${task.description} ${task.category}`.toLowerCase().includes(query.toLowerCase());
  });
  const save = async () => { try { await api.saveTask(form); setForm({ id: null, title: '', description: '', category: 'Personal', priority: 'normal', due_at: null, completed: false, reminder_minutes: 30 }); await load(); } catch (err) { setError(String(err)); } };

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="Task Manager" subtitle="Prioritas, tenggat, kategori, reminder, dan filter hari ini/terlambat." />
        {error && <ErrorBox message={error} />}
        <div className="grid gap-3 md:grid-cols-4">
          <Metric label="Total" value={String(tasks.length)} /><Metric label="Selesai" value={String(tasks.filter((t) => t.completed).length)} /><Metric label="Hari ini" value={String(tasks.filter((t) => t.due_at && new Date(t.due_at).toDateString() === new Date().toDateString()).length)} /><Metric label="Terlambat" value={String(tasks.filter((t) => t.due_at && new Date(t.due_at).getTime() < Date.now() && !t.completed).length)} />
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <div className="relative"><Search className="muted absolute left-3 top-3" size={16} /><input className="input pl-9" placeholder="Cari tugas" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="flex gap-2">{(['all', 'today', 'overdue', 'done'] as const).map((item) => <button key={item} className={`btn ${filter === item ? 'btn-primary' : ''}`} onClick={() => setFilter(item)}>{item}</button>)}</div>
        </div>
        <div className="mt-4 space-y-2">{filtered.map((task) => <div key={task.id} className="glass-soft flex items-center justify-between gap-3 p-3"><label className="flex items-start gap-3"><input className="mt-1" type="checkbox" checked={task.completed} onChange={async () => { await api.saveTask({ ...task, completed: !task.completed }); await load(); }} /><span><strong className={task.completed ? 'line-through opacity-60' : ''}>{task.title}</strong><span className="muted block text-sm">{task.category} • {task.due_at ? formatDateTime(task.due_at) : 'Tanpa tenggat'}</span></span></label><span className="flex items-center gap-2"><StatusPill tone={task.priority === 'high' ? 'error' : task.priority === 'low' ? 'muted' : 'warning'}>{task.priority}</StatusPill><button className="btn !px-2" onClick={() => setForm({ ...task })}>Edit</button><button className="btn !px-2" onClick={async () => { await api.deleteTask(task.id); await load(); }}><Trash2 size={15} /></button></span></div>)}{!filtered.length && <EmptyState title="Tidak ada tugas" body="Tambahkan tugas atau ubah filter." />}</div>
      </Card>
      <Card>
        <SectionTitle title={form.id ? 'Edit Tugas' : 'Tugas Baru'} />
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Judul"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Kategori"><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
          <Field label="Prioritas"><select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Field>
          <Field label="Tenggat"><input className="input" type="datetime-local" value={form.due_at ? toLocalInputValue(new Date(form.due_at)) : ''} onChange={(e) => setForm({ ...form, due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
          <Field label="Reminder (menit)"><input className="input" type="number" value={form.reminder_minutes} onChange={(e) => setForm({ ...form, reminder_minutes: Number(e.target.value) })} /></Field>
          <Field label="Deskripsi"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
        <button className="btn btn-primary mt-4" onClick={save}><Check size={16} /> Simpan tugas</button>
      </Card>
    </div>
  );
}

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [category, setCategory] = useState('all');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [cveKeywords, setCveKeywords] = useState('PHP, OpenSSH, Docker, Linux Kernel');
  const [cveResult, setCveResult] = useState<CveRefresh | null>(null);
  const [cvePage, setCvePage] = useState(0);
  const [notificationPage, setNotificationPage] = useState(0);
  const cvePageSize = 5;
  const notificationPageSize = 5;
  const cveMatches = cveResult?.matches ?? [];
  const cvePageCount = Math.max(1, Math.ceil(cveMatches.length / cvePageSize));
  const safeCvePage = Math.min(cvePage, cvePageCount - 1);
  const visibleCveMatches = cveMatches.slice(safeCvePage * cvePageSize, safeCvePage * cvePageSize + cvePageSize);
  const cveRangeStart = cveMatches.length ? safeCvePage * cvePageSize + 1 : 0;
  const cveRangeEnd = Math.min(cveMatches.length, safeCvePage * cvePageSize + cvePageSize);
  const load = async () => setItems(await api.listNotifications());
  useEffect(() => { load().catch((err) => setError(String(err))); api.listSettings().then((rows) => { const saved = rows.find(([key]) => key === 'cve_keywords')?.[1]; if (saved) setCveKeywords(saved); }).catch(() => undefined); }, []);
  const categories = Array.from(new Set(items.map((item) => item.category)));
  const visible = items.filter((item) => category === 'all' || item.category === category);
  const notificationPageCount = Math.max(1, Math.ceil(visible.length / notificationPageSize));
  const safeNotificationPage = Math.min(notificationPage, notificationPageCount - 1);
  const visibleNotifications = visible.slice(safeNotificationPage * notificationPageSize, safeNotificationPage * notificationPageSize + notificationPageSize);
  const notificationRangeStart = visible.length ? safeNotificationPage * notificationPageSize + 1 : 0;
  const notificationRangeEnd = Math.min(visible.length, safeNotificationPage * notificationPageSize + notificationPageSize);
  return (
    <Card>
      <SectionTitle title="Notification Center" subtitle="Riwayat lokal untuk VPS, crypto, gempa, kalender, dan tugas. Event sama tidak diduplikasi." action={<div className="flex gap-2"><button className="btn" onClick={async () => { await api.clearNotifications(true); setNotificationPage(0); await load(); }}>Hapus dibaca</button><button className="btn btn-danger" onClick={async () => { await api.clearNotifications(false); setNotificationPage(0); await load(); }}>Hapus semua</button></div>} />
      {error && <ErrorBox message={error} />}
      {success && <SuccessBox message={success} />}
      <div className="glass-soft mb-4 p-3">
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <Field label="CVE Watcher — keyword CISA KEV"><input className="input" value={cveKeywords} onChange={(e) => { setCveKeywords(e.target.value); setCvePage(0); }} placeholder="PHP, OpenSSH, Docker, Linux Kernel" /></Field>
          <div className="flex items-end"><button className="btn btn-primary" onClick={async () => { try { setError(''); setCvePage(0); await api.setSetting('cve_keywords', cveKeywords); const result = await api.cveRefresh(cveKeywords.split(',').map((item) => item.trim()).filter(Boolean)); setCveResult(result); setCvePage(0); setSuccess(`${result.matches.length} CVE cocok, ${result.notifications_created} notifikasi baru dari CISA KEV.`); setNotificationPage(0); await load(); } catch (err) { setError(String(err)); } }}>Cek CVE</button></div>
        </div>
        {cveResult && <div className="mt-3 space-y-2">{visibleCveMatches.map((item) => <div key={item.cve_id} className="rounded-2xl border border-[var(--border)] p-3 text-sm"><strong>{item.cve_id} — {item.vendor_project} {item.product}</strong><span className="muted block">{item.vulnerability_name} • Due {item.due_date} • Keyword: {item.matched_keywords.join(', ')}</span></div>)}{!cveResult.matches.length && <p className="muted text-sm">Tidak ada CVE KEV yang cocok dengan keyword.</p>}{cveMatches.length > 0 && <div className="flex items-center justify-between gap-3 pt-1"><button className="btn" disabled={safeCvePage <= 0} onClick={() => setCvePage(Math.max(0, safeCvePage - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {safeCvePage + 1} / {cvePageCount} • {cveRangeStart}-{cveRangeEnd} dari {cveMatches.length}</span><button className="btn" disabled={safeCvePage >= cvePageCount - 1} onClick={() => setCvePage(Math.min(cvePageCount - 1, safeCvePage + 1))}>Next <ChevronRight size={16} /></button></div>}<p className="faint text-xs">Sumber: {cveResult.source} • katalog {cveResult.catalog_version ?? '—'} • diambil {formatDateTime(cveResult.fetched_at)}</p></div>}
      </div>
      <div className="flex flex-wrap gap-2"><button className={`btn ${category === 'all' ? 'btn-primary' : ''}`} onClick={() => { setCategory('all'); setNotificationPage(0); }}>Semua</button>{categories.map((item) => <button key={item} className={`btn ${category === item ? 'btn-primary' : ''}`} onClick={() => { setCategory(item); setNotificationPage(0); }}>{item}</button>)}</div>
      <div className="mt-4 space-y-2">{visibleNotifications.map((item) => <div key={item.id} className={`glass-soft flex items-start justify-between gap-3 p-3 ${item.read ? 'opacity-70' : ''}`}><span className="flex gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-[rgba(255,121,0,.14)] text-[var(--accent-3)]"><Bell size={18} /></span><span><strong>{item.title}</strong><span className="muted block text-sm">{item.body}</span><span className="faint text-xs">{item.category} • {item.source} • {formatDateTime(item.created_at)}</span></span></span><button className="btn" onClick={async () => { await api.markNotificationRead(item.id, !item.read); await load(); }}>{item.read ? 'Tandai belum' : 'Tandai dibaca'}</button></div>)}{!visible.length && <EmptyState title="Tidak ada notifikasi" body="Notifikasi baru dari modul NEXORA akan muncul di sini." />}{visible.length > 0 && <div className="flex items-center justify-between gap-3 pt-1"><button className="btn" disabled={safeNotificationPage <= 0} onClick={() => setNotificationPage(Math.max(0, safeNotificationPage - 1))}><ChevronLeft size={16} /> Previous</button><span className="muted text-sm font-bold">Halaman {safeNotificationPage + 1} / {notificationPageCount} • {notificationRangeStart}-{notificationRangeEnd} dari {visible.length}</span><button className="btn" disabled={safeNotificationPage >= notificationPageCount - 1} onClick={() => setNotificationPage(Math.min(notificationPageCount - 1, safeNotificationPage + 1))}>Next <ChevronRight size={16} /></button></div>}</div>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="glass-soft p-3"><p className="faint text-xs font-bold uppercase">{label}</p><p className="mt-1 text-2xl font-black">{value}</p></div>;
}
