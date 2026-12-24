const STORAGE_SOUND_KEY = 'droiddrop_sound_enabled_v1';

let audioCtx: AudioContext | null = null;

export function isSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_SOUND_KEY);
    if (raw === 'false') return false;
  } catch {
    // Default enabled
  }
  return true;
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_SOUND_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage error
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !isSoundEnabled()) return null;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => undefined);
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playTapSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 520, 0, 0.035, 0.028, 'triangle');
}

export function playConnectSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.14, 0.055, 'sine');
  playTone(ctx, 659.25, 0.08, 0.18, 0.055, 'sine');
}

export function playIncomingSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 587.33, 0, 0.16, 0.06, 'sine');
  playTone(ctx, 880, 0.11, 0.24, 0.055, 'sine');
}

export function playCompleteSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.14, 0.055, 'sine');
  playTone(ctx, 659.25, 0.085, 0.16, 0.055, 'sine');
  playTone(ctx, 783.99, 0.17, 0.28, 0.065, 'sine');
}
