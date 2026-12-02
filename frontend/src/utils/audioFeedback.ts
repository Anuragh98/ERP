/**
 * Web Audio API feedback for high-throughput cashier scanning.
 * 880Hz crisp beep on scan hit (with loud mode for camera/noisy counters);
 * 220Hz double buzz on missing barcode or error.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

/**
 * Call inside a user click/keydown gesture (e.g. opening Camera Scanner)
 * so mobile browsers unlock AudioContext before async camera callbacks fire.
 */
export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore unlock errors
  }
}

function playTone(
  frequency: number,
  durationSec: number,
  delaySec = 0,
  type: OscillatorType = "sine",
  gainPeak = 0.5
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const startAt = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startAt);

  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.001, startAt + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.01);
}

export function playSuccessBeep(loud = false): void {
  try {
    if (loud) {
      // Loud, unmistakable retail barcode scanner beep for camera & mobile speakers
      playTone(1046, 0.14, 0, "square", 0.55);
      playTone(2093, 0.12, 0, "triangle", 0.35);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(70);
      }
    } else {
      playTone(880, 0.1, 0, "triangle", 0.45);
    }
  } catch {
    // Ignore audio context errors when browser blocks autoplay before gesture
  }
}

export function playErrorBuzz(): void {
  try {
    playTone(220, 0.12, 0, "sawtooth", 0.4);
    playTone(220, 0.14, 0.16, "sawtooth", 0.4);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([60, 40, 60]);
    }
  } catch {
    // Ignore audio context errors
  }
}
