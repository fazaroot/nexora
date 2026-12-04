import { api } from './api';

let audioContext: AudioContext | null = null;
let timer: number | undefined;
let previewTimer: number | undefined;
let oscillators: OscillatorNode[] = [];
let customAudio: HTMLAudioElement | null = null;
let customBufferSource: AudioBufferSourceNode | null = null;
let customObjectUrl: string | null = null;

function context() {
  if (!audioContext) audioContext = new AudioContext();
  return audioContext;
}

function tone(frequency: number, startOffset: number, duration: number, type: OscillatorType, gainValue: number) {
  const ctx = context();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(gainValue, ctx.currentTime + startOffset + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(ctx.currentTime + startOffset);
  oscillator.stop(ctx.currentTime + startOffset + duration + 0.05);
  oscillators.push(oscillator);
}

function playPattern(sound: string) {
  oscillators = [];
  if (sound === 'bell') {
    tone(880, 0, 0.45, 'sine', 0.28); tone(660, 0.18, 0.45, 'sine', 0.22); tone(880, 0.5, 0.6, 'sine', 0.28);
  } else if (sound === 'siren') {
    tone(620, 0, 0.35, 'sawtooth', 0.18); tone(980, 0.35, 0.35, 'sawtooth', 0.18); tone(620, 0.7, 0.35, 'sawtooth', 0.18); tone(980, 1.05, 0.35, 'sawtooth', 0.18);
  } else if (sound === 'soft') {
    tone(523.25, 0, 0.7, 'sine', 0.16); tone(659.25, 0.25, 0.7, 'sine', 0.14); tone(783.99, 0.5, 0.9, 'sine', 0.12);
  } else {
    tone(880, 0, 0.16, 'square', 0.16); tone(880, 0.25, 0.16, 'square', 0.16); tone(1174.66, 0.5, 0.3, 'square', 0.16);
  }
  navigator.vibrate?.([220, 120, 220, 120, 320]);
}

function stopCustomPlayback() {
  if (previewTimer) window.clearTimeout(previewTimer);
  previewTimer = undefined;
  if (customBufferSource) {
    try { customBufferSource.stop(); } catch { /* already stopped */ }
    customBufferSource = null;
  }
  if (customAudio) {
    customAudio.pause();
    customAudio.currentTime = 0;
    customAudio = null;
  }
  if (customObjectUrl) {
    URL.revokeObjectURL(customObjectUrl);
    customObjectUrl = null;
  }
}

function dataUrlToBytes(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const match = /^data:([^;,]+);base64,([\s\S]*)$/.exec(dataUrl);
  if (!match) throw new Error('Data suara kustom tidak valid.');
  const binary = atob(match[2].replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (!bytes.length) throw new Error('File suara kustom kosong.');
  return { mime: match[1], bytes };
}

async function playCustomSound(sound: string, loop: boolean, preview: boolean) {
  const ctx = context();
  await ctx.resume().catch(() => undefined);
  const dataUrl = await api.getAlarmSoundData(sound.slice(5));
  const { mime, bytes } = dataUrlToBytes(dataUrl);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  try {
    const buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    stopCustomPlayback();
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = loop;
    gain.gain.value = 1;
    source.connect(gain).connect(ctx.destination);
    customBufferSource = source;
    source.onended = () => { if (customBufferSource === source) customBufferSource = null; };
    source.start();
    if (preview) {
      previewTimer = window.setTimeout(() => {
        try { source.stop(); } catch { /* already stopped */ }
        if (customBufferSource === source) customBufferSource = null;
      }, 4000);
    }
    navigator.vibrate?.([220, 120, 220, 120, 320]);
    return;
  } catch {
    stopCustomPlayback();
    const blob = new Blob([arrayBuffer], { type: mime });
    customObjectUrl = URL.createObjectURL(blob);
    customAudio = new Audio(customObjectUrl);
    customAudio.loop = loop;
    customAudio.preload = 'auto';
    await customAudio.play();
    if (preview) previewTimer = window.setTimeout(stopCustomPlayback, 4000);
    navigator.vibrate?.([220, 120, 220, 120, 320]);
  }
}

export function startAlarmSound(sound: string) {
  stopAlarmSound();
  if (sound.startsWith('file:')) {
    void playCustomSound(sound, true, false).catch(() => {
      playPattern('digital');
      timer = window.setInterval(() => playPattern('digital'), 1800);
    });
    return;
  }
  const ctx = context();
  void ctx.resume();
  playPattern(sound);
  timer = window.setInterval(() => playPattern(sound), 1800);
}

export function stopAlarmSound() {
  if (timer) window.clearInterval(timer);
  timer = undefined;
  for (const oscillator of oscillators) {
    try { oscillator.stop(); } catch { /* already stopped */ }
  }
  oscillators = [];
  stopCustomPlayback();
  navigator.vibrate?.(0);
}

export async function previewAlarmSound(sound: string) {
  stopAlarmSound();
  if (sound.startsWith('file:')) {
    await playCustomSound(sound, false, true);
    return;
  }
  const ctx = context();
  await ctx.resume().catch(() => undefined);
  playPattern(sound);
}
