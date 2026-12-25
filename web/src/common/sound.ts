// Synthesized sound cues for the main screen (no audio files needed).
let ctx: AudioContext | null = null;
export const audioContext = () => ctx;

/** Must be called from a tap/click so browsers allow audio. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    // A sleeping computer or a changed speaker can pause the sound: bring it back on the next chance.
    for (const ev of ["pointerdown", "keydown", "visibilitychange"]) document.addEventListener(ev, () => { if (!document.hidden) unlockAudio(); });
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "square", vol = 0.12, slideTo?: number) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(start: number, dur: number, vol = 0.1) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.buffer = buf;
  src.connect(gain).connect(ctx.destination);
  src.start(t0);
}

/** Filtered noise: an aerosol can's hiss. */
function hiss(start: number, dur: number, vol = 0.08) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 5200;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.04);
  gain.gain.setValueAtTime(vol, t0 + dur - 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.buffer = buf;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t0);
}

export const sfx = {
  spray: () => { hiss(0, 0.5, 0.09); hiss(0.6, 0.18, 0.05); },
  stamp: () => { tone(90, 0, 0.18, "sine", 0.35, 50); noise(0, 0.08, 0.2); },
  bounce: (i: number) => { tone(180 - i * 25, 0, 0.06, "triangle", 0.14 - i * 0.03); noise(0, 0.03, 0.08 - i * 0.02); },
  pop: () => { for (let i = 0; i < 5; i++) tone(700 + Math.random() * 900, i * 0.04, 0.05, "triangle", 0.06); },
  join: () => { tone(660, 0, 0.08, "triangle"); tone(990, 0.08, 0.12, "triangle"); },
  tick: () => tone(1200, 0, 0.05, "square", 0.06),
  warn: () => tone(880, 0, 0.12, "square", 0.1),
  buzzer: () => { tone(140, 0, 0.7, "sawtooth", 0.2); tone(147, 0, 0.7, "sawtooth", 0.15); },
  ding: () => { tone(1047, 0, 0.25, "triangle", 0.18); tone(1568, 0.08, 0.35, "triangle", 0.14); },
  nope: () => { tone(330, 0, 0.18, "square", 0.12, 250); tone(250, 0.2, 0.35, "square", 0.12, 180); },
  roll: () => { for (let i = 0; i < 8; i++) noise(i * 0.06, 0.05, 0.12); },
  step: () => tone(520, 0, 0.06, "triangle", 0.1),
  reveal: () => { tone(400, 0, 0.35, "sine", 0.12, 1200); noise(0, 0.3, 0.05); },
  drumroll: () => { for (let i = 0; i < 30; i++) noise(i * 0.05, 0.04, 0.05 + i * 0.004); tone(523, 1.55, 0.5, "triangle", 0.2); },
  fanfare: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, i === 3 ? 0.8 : 0.16, "square", 0.12)); },
  win: () => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.15, i === 5 ? 1 : 0.17, "square", 0.13)); },
};

/** Reads a caption aloud with the browser's built-in voice, if the VIP turned it on. */
export function announce(text: string) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  u.pitch = 1.1;
  window.speechSynthesis.speak(u);
}
