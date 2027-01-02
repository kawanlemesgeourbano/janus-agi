// Modern warm UI sound design: soft sine-glass / marimba micro-interactions, low-fatigue frequencies, zero harsh beeps.
type CueProfile = {
 notes: number[];
 step?: number;
 duration?: number;
 bend?: number;
 endBend?: number;
 waveA?: OscillatorType;
 waveB?: OscillatorType;
 ratio?: number;
 levelA?: number;
 levelB?: number;
 cutoff?: number;
};

let context: AudioContext | undefined;
let pending = '';
let installed = false;
let lastTime = -1000;

const cues: Record<string, CueProfile> = {
 // Subtle modern UI & assistant micro-interactions (warm mid-range pentatonic palette)
 curious: { notes: [329.63, 392.0, 440.0], step: 0.065, duration: 0.2, bend: 0.985, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 wave: { notes: [293.66, 369.99, 440.0, 554.37], step: 0.085, duration: 0.34, bend: 0.99, ratio: 1.5, levelA: 0.032, levelB: 0.006 },
 expand: { notes: [261.63, 329.63], step: 0.055, duration: 0.18, bend: 0.98, ratio: 1.5, levelA: 0.024, levelB: 0.004 },
 fold: { notes: [329.63, 261.63], step: 0.055, duration: 0.17, endBend: 0.97, ratio: 1.5, levelA: 0.022, levelB: 0.004 },
 navigate: { notes: [349.23], duration: 0.11, bend: 0.98, ratio: 2, levelA: 0.02, levelB: 0.003 },
 project: { notes: [293.66, 369.99, 440.0], step: 0.07, duration: 0.24, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 plugin: { notes: [329.63, 415.3, 493.88], step: 0.07, duration: 0.26, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 radialOpen: { notes: [293.66, 392.0], step: 0.055, duration: 0.19, bend: 0.98, ratio: 1.5, levelA: 0.025, levelB: 0.004 },
 radialClose: { notes: [369.99, 277.18], step: 0.055, duration: 0.17, endBend: 0.97, ratio: 1.5, levelA: 0.022, levelB: 0.004 },
 greet: { notes: [293.66, 369.99, 440.0], step: 0.09, duration: 0.34, bend: 0.99, ratio: 1.5, levelA: 0.03, levelB: 0.005 },
 finish: { notes: [349.23, 440.0], step: 0.06, duration: 0.22, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 response: { notes: [293.66, 349.23, 440.0, 523.25], step: 0.07, duration: 0.26, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 connected: { notes: [261.63, 329.63, 392.0, 493.88], step: 0.075, duration: 0.3, ratio: 1.5, levelA: 0.03, levelB: 0.005 },
 toggle: { notes: [392.0, 440.0], step: 0.042, duration: 0.12, ratio: 1.5, levelA: 0.02, levelB: 0.003 },
 pin: { notes: [369.99, 466.16], step: 0.048, duration: 0.13, ratio: 1.5, levelA: 0.022, levelB: 0.003 },
 unpin: { notes: [415.3, 329.63], step: 0.048, duration: 0.13, ratio: 1.5, levelA: 0.022, levelB: 0.003 },
 clear: { notes: [349.23, 277.18], step: 0.055, duration: 0.17, ratio: 1.5, levelA: 0.022, levelB: 0.003 },
 love: { notes: [349.23, 440.0, 523.25], step: 0.08, duration: 0.28, bend: 0.99, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 slap: { notes: [196.0, 146.83], step: 0.055, duration: 0.16, bend: 1.05, endBend: 0.92, ratio: 1.5, levelA: 0.028, levelB: 0.004 },
 open: { notes: [293.66, 369.99], step: 0.052, duration: 0.16, ratio: 1.5, levelA: 0.022, levelB: 0.004 },
 send: { notes: [349.23, 466.16], step: 0.05, duration: 0.17, bend: 0.98, ratio: 1.5, levelA: 0.024, levelB: 0.004 },
 question: { notes: [311.13, 392.0], step: 0.06, duration: 0.19, bend: 0.98, ratio: 1.5, levelA: 0.024, levelB: 0.004 },
 error: { notes: [220.0, 185.0], step: 0.085, duration: 0.22, endBend: 0.96, ratio: 1.5, levelA: 0.028, levelB: 0.004, cutoff: 820 },
 close: { notes: [329.63, 261.63], step: 0.05, duration: 0.16, ratio: 1.5, levelA: 0.02, levelB: 0.003 },
 save: { notes: [329.63, 440.0], step: 0.055, duration: 0.2, ratio: 1.5, levelA: 0.025, levelB: 0.004 },

 // Character & ambient cues — warm, mellow, contemporary
 happy: { notes: [329.63, 392.0, 493.88], step: 0.068, duration: 0.24, bend: 0.99, ratio: 1.5, levelA: 0.026, levelB: 0.004 },
 wink: { notes: [392.0, 493.88], step: 0.05, duration: 0.14, bend: 0.98, ratio: 1.5, levelA: 0.02, levelB: 0.003 },
 celebrate: { notes: [293.66, 369.99, 440.0, 554.37], step: 0.068, duration: 0.28, ratio: 1.5, levelA: 0.03, levelB: 0.005 },
 concerned: { notes: [293.66, 261.63, 233.08], step: 0.085, duration: 0.22, endBend: 0.97, ratio: 1.5, levelA: 0.025, levelB: 0.004 },
 thinking: { notes: [293.66, 349.23], step: 0.095, duration: 0.2, levelA: 0.02, levelB: 0.003, ratio: 1.5 },
 listening: { notes: [329.63, 415.3], step: 0.075, duration: 0.2, levelA: 0.022, levelB: 0.003, ratio: 1.5 },
 sleep: { notes: [329.63, 293.66, 246.94, 220.0], step: 0.125, duration: 0.36, endBend: 0.97, ratio: 1.5, levelA: 0.022, levelB: 0.003 },
 wake: { notes: [246.94, 311.13, 369.99, 440.0], step: 0.08, duration: 0.26, bend: 0.98, ratio: 1.5, levelA: 0.025, levelB: 0.004 },
 scan: { notes: [349.23, 440.0, 392.0], step: 0.058, duration: 0.16, ratio: 1.5, levelA: 0.022, levelB: 0.004 },
 focus: { notes: [349.23, 440.0], step: 0.055, duration: 0.16, bend: 0.985, ratio: 1.5, levelA: 0.022, levelB: 0.003 },
 dizzy: { notes: [329.63, 293.66, 261.63], step: 0.085, duration: 0.21, bend: 1.03, endBend: 0.94, ratio: 1.5, levelA: 0.024, levelB: 0.004 },
 annoyed: { notes: [220.0, 185.0], step: 0.09, duration: 0.19, endBend: 0.95, ratio: 1.5, levelA: 0.024, levelB: 0.004, cutoff: 800 },
 shy: { notes: [329.63, 392.0, 369.99], step: 0.082, duration: 0.22, bend: 0.985, levelA: 0.022, levelB: 0.003, ratio: 1.5 },
 proud: { notes: [293.66, 369.99, 440.0, 554.37], step: 0.075, duration: 0.3, ratio: 1.5, levelA: 0.028, levelB: 0.005 },
 idea: { notes: [369.99, 466.16, 554.37], step: 0.062, duration: 0.28, bend: 0.985, ratio: 1.5, levelA: 0.026, levelB: 0.005 },
 glitch: { notes: [246.94, 207.65, 185.0], step: 0.06, duration: 0.16, endBend: 0.94, ratio: 1.5, levelA: 0.024, levelB: 0.004, cutoff: 760 },
 startup: { notes: [220.0, 277.18, 329.63, 440.0], step: 0.125, duration: 0.52, bend: 0.99, ratio: 1.5, levelA: 0.03, levelB: 0.006 },
 softAppear: { notes: [293.66, 369.99, 440.0], step: 0.095, duration: 0.34, bend: 0.99, ratio: 1.5, levelA: 0.022, levelB: 0.004 },
 easterEgg: { notes: [329.63, 369.99, 440.0, 493.88, 554.37], step: 0.085, duration: 0.26, bend: 0.99, ratio: 1.5, levelA: 0.026, levelB: 0.004 },
 callRing: { notes: [329.63, 440.0, 523.25, 659.25], step: 0.09, duration: 0.38, bend: 0.99, ratio: 1.5, levelA: 0.036, levelB: 0.006 }
};

export const Sound = {
 enabled: true,
 cues: Object.keys(cues),
 setup() {
  if (installed) return;
  installed = true;
  const activate = () => void this.unlock();
  window.addEventListener('pointerdown', activate, { capture: true, passive: true });
  window.addEventListener('keydown', activate, { capture: true });
 },
 async unlock() {
  if (!this.enabled) return;
  try {
   context ??= new AudioContext();
   if (context.state !== 'running') await context.resume();
   if (context.state === 'running' && pending) {
    const cue = pending;
    pending = '';
    this.play(cue);
   }
  } catch {
   /* No sound device or autoplay blocked; retry on the next interaction. */
  }
 },
 play(name: string) {
  const cue = cues[name];
  if (!this.enabled || !cue) return;
  try {
   context ??= new AudioContext();
   if (context.state !== 'running') {
    pending = name;
    void this.unlock();
    return;
   }
   const now = performance.now();
   if (now - lastTime < 75) return;
   lastTime = now;

   const start = context.currentTime;
   const step = cue.step ?? 0.072;
   const duration = cue.duration ?? 0.22;
   const bend = cue.bend ?? 1;
   const endBend = cue.endBend ?? 1;
   const ratio = cue.ratio ?? 1.5;
   const layers: [number, number, OscillatorType][] = [
    [1, cue.levelA ?? 0.026, cue.waveA ?? 'sine'],
    [ratio, cue.levelB ?? 0.0045, cue.waveB ?? 'sine']
   ];

   // Optional warm low-pass filter (gracefully skipped in minimal test mocks without createBiquadFilter)
   const canFilter = typeof (context as AudioContext & { createBiquadFilter?: unknown }).createBiquadFilter === 'function';
   const masterOut = canFilter ? context.createBiquadFilter() : null;
   if (masterOut) {
    masterOut.type = 'lowpass';
    masterOut.frequency.setValueAtTime(cue.cutoff ?? 1450, start);
    masterOut.Q.setValueAtTime(0.6, start);
    masterOut.connect(context.destination);
   }

   cue.notes.forEach((frequency, index) => {
    const time = start + index * step;
    for (const [mult, level, type] of layers) {
     const oscillator = context!.createOscillator();
     const gain = context!.createGain();
     oscillator.type = type;
     const baseFreq = frequency * mult;
     oscillator.frequency.setValueAtTime(baseFreq * bend, time);
     oscillator.frequency.exponentialRampToValueAtTime(baseFreq, time + 0.032);
     if (endBend !== 1) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(40, baseFreq * endBend), time + duration);
     }
     // Soft, rounded attack & silky exponential release (like frosted glass / soft marimba)
     const peak = level / (1 + index * 0.1);
     gain.gain.setValueAtTime(0.0001, time);
     gain.gain.linearRampToValueAtTime(peak, time + 0.018);
     gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
     oscillator.connect(gain);
     gain.connect(masterOut ?? context!.destination);
     oscillator.start(time);
     oscillator.stop(time + duration + 0.015);
     oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
     };
    }
   });
  } catch {
   /* Audio remains optional when an output device is unavailable. */
  }
 }
};


