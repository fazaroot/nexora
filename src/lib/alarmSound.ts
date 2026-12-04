import { api } from './api';

let audioContext: AudioContext | null = null;
let timer: number | undefined;
let oscillators: OscillatorNode[] = [];
let customAudio: HTMLAudioElement | null = null;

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

export function startAlarmSound(sound: string) {
  stopAlarmSound();
  if (sound.startsWith('file:')) {
    void api.getAlarmSoundData(sound.slice(5)).then((dataUrl) => {
      customAudio = new Audio(dataUrl);
      customAudio.loop = true;
      void customAudio.play();
      navigator.vibrate?.([220, 120, 220, 120, 320]);
    }).catch(() => playPattern('digital'));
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
  if (customAudio) { customAudio.pause(); customAudio.currentTime = 0; customAudio = null; }
  navigator.vibrate?.(0);
}

export function previewAlarmSound(sound: string) {
  if (sound.startsWith('file:')) {
    void api.getAlarmSoundData(sound.slice(5)).then((dataUrl) => { const audio = new Audio(dataUrl); void audio.play(); window.setTimeout(() => audio.pause(), 4000); });
    return;
  }
  const ctx = context();
  void ctx.resume();
  playPattern(sound);
}
