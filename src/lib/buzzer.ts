"use client";
/**
 * Timer buzzer made with the Web Audio API (no sound file). Browsers only allow sound after the
 * person has clicked or tapped the page once, so the first pointer press "unlocks" audio.
 */
type Ctx = AudioContext;
let ctx: Ctx | null = null;

function context(): Ctx | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

/** Call once on the page: resumes audio on the first click/tap/key. */
export function unlockAudioOnFirstGesture() {
  if (typeof window === "undefined") return () => {};
  const unlock = () => { void context()?.resume(); };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
  return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
}

/** Three loud buzzes (~1.5 s): the end of a timed part. */
export function playBuzzer() {
  const c = context();
  if (!c) return;
  void c.resume();
  const start = c.currentTime + 0.05;
  for (let i = 0; i < 3; i++) {
    const t = start + i * 0.5;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(440, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.setValueAtTime(0.35, t + 0.33);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.4);
  }
}

/** One bell strike: a sine tone with bell-like overtones and a long ring-out. */
function strike(c: Ctx, t: number, freq: number, level: number) {
  const partials: [number, number][] = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]];
  for (const [mult, amp] of partials) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * mult, t);
    const peak = level * amp;
    const ring = 1.6 / mult + 0.3;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + ring + 0.05);
  }
}

/** Bell for "complete your ratings" reminders: ding-dong, rung twice (~3 s). */
export function playBell() {
  const c = context();
  if (!c) return;
  void c.resume();
  const start = c.currentTime + 0.05;
  for (const offset of [0, 1.4]) {
    strike(c, start + offset, 880, 0.4);
    strike(c, start + offset + 0.45, 659.25, 0.4);
  }
}

/** A single soft ding: confirms a reminder was sent. */
export function playDing() {
  const c = context();
  if (!c) return;
  void c.resume();
  strike(c, c.currentTime + 0.02, 1046.5, 0.25);
}
