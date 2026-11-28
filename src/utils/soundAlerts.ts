// Web Audio API operational alert synthesizer for Kitchen Display System (KDS),
// Counter POS, and Waiter interfaces. Respects browser autoplay rules by unlocking
// cleanly on user gesture ("Start Shift" or enabling sound).

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export async function unlockOperationalAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // Silent warm-up pulse
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

function playToneSequence(
  notes: { freq: number; duration: number; delay: number; type?: OscillatorType; volume?: number }[]
): boolean {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;

  const now = ctx.currentTime;
  notes.forEach(({ freq, duration, delay, type = 'triangle', volume = 0.18 }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + delay);

    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.exponentialRampToValueAtTime(volume, now + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + duration + 0.02);
  });
  return true;
}

/** High-clarity kitchen ticket bell chime (NEW ORDER on KDS) */
export function playKitchenNewOrderSound(): boolean {
  return playToneSequence([
    { freq: 880, duration: 0.16, delay: 0, type: 'triangle', volume: 0.22 },
    { freq: 1174.66, duration: 0.22, delay: 0.17, type: 'triangle', volume: 0.24 },
    { freq: 880, duration: 0.16, delay: 0.42, type: 'triangle', volume: 0.2 },
    { freq: 1318.51, duration: 0.32, delay: 0.59, type: 'sine', volume: 0.24 },
  ]);
}

/** Counter POS incoming order ping */
export function playCounterOrderSound(): boolean {
  return playToneSequence([
    { freq: 783.99, duration: 0.15, delay: 0, type: 'sine', volume: 0.18 },
    { freq: 1046.5, duration: 0.25, delay: 0.15, type: 'sine', volume: 0.2 },
  ]);
}

/** Urgent double-bell chime for Waiter Call on Counter & Waiter screens */
export function playWaiterCallSound(): boolean {
  return playToneSequence([
    { freq: 659.25, duration: 0.14, delay: 0, type: 'sine', volume: 0.2 },
    { freq: 987.77, duration: 0.22, delay: 0.15, type: 'sine', volume: 0.22 },
    { freq: 659.25, duration: 0.14, delay: 0.45, type: 'sine', volume: 0.2 },
    { freq: 987.77, duration: 0.28, delay: 0.6, type: 'sine', volume: 0.22 },
  ]);
}

/** Ready-for-pickup ding */
export function playOrderReadySound(): boolean {
  return playToneSequence([
    { freq: 587.33, duration: 0.12, delay: 0, type: 'sine', volume: 0.16 },
    { freq: 880, duration: 0.26, delay: 0.12, type: 'sine', volume: 0.18 },
  ]);
}

export interface WakeLockController {
  release: () => Promise<void>;
}

/** Screen Wake Lock API helper for Kitchen Display tablets */
export async function requestScreenWakeLock(): Promise<WakeLockController | null> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
      };
    };
    if (!nav.wakeLock) return null;
    const sentinel = await nav.wakeLock.request('screen');
    return {
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // ignore release error
        }
      },
    };
  } catch {
    return null;
  }
}
