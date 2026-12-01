// Zero-dependency Web Audio API retro office SFX synthesizer

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(freq: number, duration: number, type: OscillatorType = 'triangle', gainVal = 0.06, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(gainVal, ctx.currentTime + delay + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration + 0.02);
}

export function playOfficeSfx(
  kind: 'sms' | 'scan' | 'alarm' | 'jury' | 'boss_bell' | 'approve_truck' | 'reject' | 'click'
) {
  try {
    switch (kind) {
      case 'sms':
        tone(660, 0.09, 'sine', 0.06, 0);
        tone(880, 0.14, 'sine', 0.06, 0.08);
        break;
      case 'scan':
        tone(520, 0.06, 'square', 0.03, 0);
        tone(780, 0.08, 'square', 0.03, 0.07);
        break;
      case 'alarm':
        tone(320, 0.14, 'sawtooth', 0.05, 0);
        tone(220, 0.18, 'sawtooth', 0.05, 0.15);
        tone(320, 0.14, 'sawtooth', 0.05, 0.34);
        break;
      case 'jury':
        tone(440, 0.07, 'triangle', 0.04, 0);
        tone(554, 0.07, 'triangle', 0.04, 0.07);
        tone(659, 0.09, 'triangle', 0.04, 0.14);
        break;
      case 'boss_bell':
        tone(987, 0.12, 'sine', 0.06, 0);
        tone(1318, 0.22, 'sine', 0.06, 0.11);
        break;
      case 'approve_truck':
        // Rubber stamp + cheerful truck double-honk
        tone(240, 0.07, 'triangle', 0.07, 0);
        tone(523, 0.09, 'square', 0.035, 0.1);
        tone(659, 0.14, 'square', 0.035, 0.21);
        break;
      case 'reject':
        tone(280, 0.12, 'sawtooth', 0.04, 0);
        tone(190, 0.2, 'sawtooth', 0.04, 0.13);
        break;
      case 'click':
        tone(720, 0.04, 'triangle', 0.03, 0);
        break;
    }
  } catch {
    // Ignore audio policy restrictions
  }
}
