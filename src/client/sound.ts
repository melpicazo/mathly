/** Sounds are synthesised with Web Audio, so there are no audio files to load. */

/** A sound held back longer than this (audio still locked by the browser) is dropped, not played late. */
const MAX_LATE_MS = 300;

let ctx: AudioContext | null = null;

function context(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}

/** Browsers keep audio locked until the page is clicked or a key is pressed. */
export function unlockSoundOnGesture(): void {
  for (const type of ['pointerdown', 'click', 'keydown']) {
    document.addEventListener(type, () => void context().resume().catch(() => {}), { capture: true });
  }
}

function tone(freq: number, seconds: number, volume: number, type: OscillatorType, delay = 0): void {
  const asked = performance.now();
  const c = context();
  c.resume()
    .then(() => {
      if (performance.now() - asked > MAX_LATE_MS) return;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const t = c.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + seconds);
    })
    .catch(() => {});
}

/** 5, 4, 3, 2, 1. */
export function playCountdownBeep(): void {
  tone(660, 0.18, 0.4, 'sine');
}

/** The scroll begins. */
export function playGo(): void {
  tone(1320, 0.5, 0.4, 'sine');
}

/** Alternates a higher "tick" and a lower "tock". */
export function playTick(beat: number): void {
  tone(beat % 2 === 0 ? 1500 : 1000, 0.06, 0.5, 'triangle');
}

/** Someone won: a rising C major run that lands on a held chord. */
export function playVictory(): void {
  [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.3, 0.3, 'triangle', i * 0.15));
  for (const f of [523.25, 659.25, 783.99, 1046.5]) tone(f, 1.6, 0.18, 'triangle', 0.45);
}
