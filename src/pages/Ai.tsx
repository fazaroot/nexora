import { useEffect, useState } from 'react';
import { Bot, KeyRound, Send, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { AiMessage, AiProvider } from '../lib/types';
import { Card, ErrorBox, Field, SectionTitle, StatusPill, SuccessBox } from '../components/ui';

const presets = [
  { name: 'ChatGPT / OpenAI', kind: 'openai_compatible', base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { name: 'Grok / xAI', kind: 'openai_compatible', base_url: 'https://api.x.ai/v1', model: 'grok-2-latest' },
  { name: 'Claude / Anthropic', kind: 'anthropic', base_url: 'https://api.anthropic.com', model: 'claude-3-5-sonnet-latest' },
  { name: 'Gemini / Google', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com', model: 'gemini-1.5-flash' },
  { name: 'DeepSeek', kind: 'openai_compatible', base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: 'OpenRouter', kind: 'openai_compatible', base_url: 'https://openrouter.ai/api/v1', model: '' },
  { name: 'Groq', kind: 'openai_compatible', base_url: 'https://api.groq.com/openai/v1', model: '' },
  { name: 'LLM lokal / Ollama', kind: 'openai_compatible', base_url: 'http://127.0.0.1:11434/v1', model: '' },
  { name: 'Custom OpenAI-compatible', kind: 'openai_compatible', base_url: '', model: '' },
];

export function AiPage() {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('ChatGPT / OpenAI');
  const [kind, setKind] = useState('openai_compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('Kamu adalah asisten AI di NEXORA. Jawab ringkas, jujur, dan dalam Bahasa Indonesia bila pengguna memakai Bahasa Indonesia.');
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [providerData, vault] = await Promise.all([api.listAiProviders(), api.vaultStatus().catch(() => ({ configured: false, unlocked: false, biometric_enabled: false }))]);
    setProviders(providerData);
    setVaultUnlocked(Boolean(vault.unlocked));
    if (!selectedId && providerData[0]) setSelectedId(providerData[0].id);
  };
  useEffect(() => { load().catch((err) => setError(String(err))); }, []);

  const run = async (action: () => Promise<void>) => { setBusy(true); setError(''); setSuccess(''); try { await action(); } catch (err) { setError(String(err)); } finally { setBusy(false); } };
  const applyPreset = (index: number) => { const preset = presets[index]; setName(preset.name); setKind(preset.kind); setBaseUrl(preset.base_url); setModel(preset.model); };
  const saveProvider = async () => {
    const saved = await api.saveAiProvider({ name, kind, base_url: baseUrl, model, api_key: apiKey || null });
    setApiKey(''); setSelectedId(saved.id); setSuccess(`Provider ${saved.name} tersimpan. API key terenkripsi di vault dan tidak ditampilkan lagi.`);
    await load();
  };
  const send = async () => {
    if (!selectedId) throw new Error('Pilih atau simpan provider AI dulu.');
    const userMessage: AiMessage = { role: 'user', content: draft.trim() };
    if (!userMessage.content) throw new Error('Pesan kosong.');
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages); setDraft('');
    const output = await api.aiChat(selectedId, nextMessages, systemPrompt);
    setMessages([...nextMessages, { role: 'assistant', content: output.text }]);
    setSuccess(`Balasan dari ${output.provider_name} (${output.model}).`);
  };

  return (
    <div className="grid gap-4">
      <Card>
        <SectionTitle title="AI Assistant" subtitle="Hubungkan LLM dengan API key milikmu sendiri. Key disimpan terenkripsi memakai vault NEXORA; buka vault dulu di Saku VPS bila masih terkunci." action={<StatusPill tone={vaultUnlocked ? 'success' : 'warning'}>{vaultUnlocked ? 'Vault terbuka' : 'Vault terkunci'}</StatusPill>} />
        {error && <ErrorBox message={error} />}
        {success && <SuccessBox message={success} />}
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Field label="Preset provider"><select className="input" onChange={(e) => applyPreset(Number(e.target.value))}>{presets.map((preset, index) => <option key={preset.name} value={index}>{preset.name}</option>)}</select></Field>
          <Field label="Nama provider"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Jenis API"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="openai_compatible">OpenAI-compatible</option><option value="anthropic">Anthropic / Claude</option><option value="gemini">Google Gemini</option></select></Field>
          <Field label="Model"><input className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Sesuaikan dengan model akun provider" /></Field>
          <Field label="Base URL"><input className="input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></Field>
          <Field label="API key kamu"><input className="input" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Tidak ditampilkan setelah disimpan" /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-primary" disabled={busy} onClick={() => run(saveProvider)}><KeyRound size={16} /> Simpan provider</button><button className="btn" onClick={() => run(load)}>Refresh status vault</button></div>
        <p className="muted mt-3 text-sm">Model preset hanya contoh awal dan bisa diganti. Biaya API ditanggung akun provider milikmu; NEXORA tidak menyediakan key bawaan.</p>
      </Card>

      <Card>
        <SectionTitle title="Chat AI" subtitle="Pesan dikirim langsung ke provider terpilih dari perangkat ini." />
        <div className="grid gap-3">
          <Field label="Provider aktif"><select className="input" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}><option value="">Pilih provider</option>{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name} • {provider.model}{provider.has_api_key ? '' : ' • tanpa key'}</option>)}</select></Field>
          <Field label="System prompt"><textarea className="input" rows={3} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} /></Field>
          <div className="glass-soft grid max-h-[420px] gap-3 overflow-y-auto p-3">
            {messages.length ? messages.map((message, index) => <div key={index} className={message.role === 'user' ? 'ml-auto max-w-[90%] rounded-2xl bg-orange-500/20 p-3' : 'mr-auto max-w-[90%] rounded-2xl bg-white/5 p-3'}><p className="text-xs font-bold">{message.role === 'user' ? 'Kamu' : 'AI'}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{message.content}</p></div>) : <p className="muted text-sm">Belum ada percakapan.</p>}
          </div>
          <Field label="Pesan"><textarea className="input" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Tulis pertanyaan atau perintah..." /></Field>
          <div className="flex flex-wrap gap-2"><button className="btn btn-primary" disabled={busy || !draft.trim()} onClick={() => run(send)}><Send size={16} /> Kirim</button><button className="btn" onClick={() => setMessages([])}>Bersihkan chat</button>{selectedId && <button className="btn" onClick={() => run(async () => { await api.deleteAiProvider(selectedId); setSelectedId(''); setSuccess('Provider dihapus.'); await load(); })}><Trash2 size={16} /> Hapus provider</button>}</div>
        </div>
      </Card>

      <Card><SectionTitle title="Provider tersimpan" subtitle="API key tidak pernah ditampilkan kembali setelah disimpan." />{providers.length ? <div className="grid gap-2">{providers.map((provider) => <div key={provider.id} className="glass-soft flex flex-wrap items-center justify-between gap-2 p-3"><span className="flex items-center gap-2 text-sm font-bold"><Bot size={16} /> {provider.name}</span><StatusPill tone={provider.has_api_key ? 'success' : 'warning'}>{provider.has_api_key ? 'Key tersimpan' : 'Tanpa key'}</StatusPill><span className="muted text-xs">{provider.model}</span></div>)}</div> : <p className="muted text-sm">Belum ada provider AI.</p>}</Card>
    </div>
  );
}
