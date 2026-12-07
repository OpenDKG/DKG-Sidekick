// SPDX-License-Identifier: GPL-3.0-or-later
const MUTE_STORAGE_KEY = 'dkg-mini-muted';

let audioCtx: AudioContext | null = null;
let mutedState =
  typeof window !== 'undefined' && window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
let alarmLoopTimer: ReturnType<typeof setInterval> | null = null;
let unlockBound = false;

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  return audioCtx;
}

export function bindAudioUnlock(): void {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const ctx = ensureCtx();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

if (typeof window !== 'undefined') {
  bindAudioUnlock();
}

function getContext(allowEvenIfFocus = false): AudioContext | null {
  if ((mutedState && !allowEvenIfFocus) || typeof window === 'undefined') return null;
  if (mutedState) return null;
  const ctx = ensureCtx();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.09,
  delaySec = 0,
  slideToFreq?: number,
): void {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideToFreq) {
    osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + durationSec);
  }

  // Gentle low-pass filter keeps all tones warm, soft, and pleasant on the ears
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2400, now);
  filter.Q.setValueAtTime(0.7, now);

  const attack = Math.min(0.012, durationSec * 0.2);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.09,
  delaySec = 0,
  slideToFreq?: number,
): void {
  const ctx = getContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        scheduleTone(ctx, freq, durationSec, type, gainPeak, delaySec, slideToFreq);
      })
      .catch(() => {});
    return;
  }

  scheduleTone(ctx, freq, durationSec, type, gainPeak, delaySec, slideToFreq);
}

export function isSoundMuted(): boolean {
  return mutedState;
}

export function setSoundMuted(muted: boolean): void {
  mutedState = muted;
  if (muted) {
    stopReminderAlarmLoop();
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
  }
}

export function playOpenChime(): void {
  playTone(392.0, 0.13, 'sine', 0.09, 0, 493.88);   // G4 -> B4
  playTone(587.33, 0.19, 'triangle', 0.075, 0.06);  // D5 warm air
}

export function playCloseChime(): void {
  playTone(493.88, 0.13, 'sine', 0.08, 0, 392.0);   // B4 -> G4
}

export function playClickTick(): void {
  playTone(520, 0.055, 'sine', 0.075, 0, 620);      // Soft warm tactile tick
}

export function playSendChime(): void {
  playTone(440.0, 0.1, 'sine', 0.095, 0, 554.37);   // A4 -> C#5
  playTone(659.25, 0.17, 'triangle', 0.085, 0.055); // E5
}

export function playSuccessChime(): void {
  playTone(523.25, 0.12, 'sine', 0.1, 0);           // C5
  playTone(659.25, 0.13, 'sine', 0.1, 0.075);       // E5
  playTone(783.99, 0.24, 'triangle', 0.105, 0.15);  // G5 warm marimba
}

export function playAlertChime(): void {
  playTone(659.25, 0.16, 'sine', 0.13, 0);          // E5
  playTone(880.0, 0.24, 'triangle', 0.12, 0.12);    // A5
}

/**
 * Pleasant, warm melodic double-bell alarm for due reminders (never shrill).
 */
export function playReminderAlarm(): void {
  playTone(587.33, 0.18, 'sine', 0.14, 0);          // D5
  playTone(739.99, 0.18, 'sine', 0.14, 0.14);       // F#5
  playTone(880.0, 0.24, 'triangle', 0.13, 0.28);    // A5
  playTone(1174.66, 0.34, 'sine', 0.12, 0.44);      // D6

  // Gentle warm echo phrase
  playTone(880.0, 0.16, 'sine', 0.11, 0.88);
  playTone(1174.66, 0.36, 'triangle', 0.12, 1.04);
}

export function startReminderAlarmLoop(): void {
  if (mutedState) return;
  playReminderAlarm();
  if (alarmLoopTimer) return;
  alarmLoopTimer = setInterval(() => {
    if (mutedState) {
      stopReminderAlarmLoop();
      return;
    }
    playReminderAlarm();
  }, 4500);
}

export function stopReminderAlarmLoop(): void {
  if (alarmLoopTimer) {
    clearInterval(alarmLoopTimer);
    alarmLoopTimer = null;
  }
}

export function playErrorChime(): void {
  playTone(293.66, 0.13, 'sine', 0.09, 0, 246.94);  // D4 -> B3
  playTone(220.0, 0.18, 'triangle', 0.085, 0.11);   // A3
}
