// Looping music for the TV: one of the owner's own tracks, and never while anyone sings.
import bounce from "../music/bounce.mp3";
import type { Phase } from "../../../shared/types";
import { audioContext } from "./sound";

/**
 * "Boardgame Bounce" (each of the owner's games has its own track). It plays from the
 * start, then repeats loopStart..loopEnd (seconds); the crossfade is baked into the file.
 * To swap the song, use scripts/make-loops.py in the Wisecrack repo.
 */
const TRACK = { url: bounce, loopStart: 15.19, loopEnd: 58.803 };
const MUSIC_LEVEL = 0.45;

/** From the moment a word shows until the singing is judged, the room belongs to the singers. */
const SINGING: Phase[] = ["reveal", "sing", "judge", "speed", "speedConfirm"];
export const musicFits = (phase: Phase) => SINGING.indexOf(phase) < 0;

// ------------------------------------------------------------------ on/off and volume (kept on this screen)

const PREFS = "reprise:tvMusic";
export interface MusicPrefs { on: boolean; volume: number }
let prefs: MusicPrefs = { on: true, volume: 0.8 };
try {
  const saved = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<MusicPrefs>;
  if (typeof saved.on === "boolean") prefs.on = saved.on;
  if (typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 1) prefs.volume = saved.volume;
} catch { /* storage off or unreadable: keep the defaults */ }

export const musicPrefs = () => prefs;
export function setMusicPrefs(patch: Partial<MusicPrefs>): MusicPrefs {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* fine, just not remembered */ }
  level(0.1);
  return prefs;
}

// ------------------------------------------------------------------ playing

let gain: GainNode | null = null;
let loading = false;
let wanted = false;

function level(tc: number) {
  if (!gain) return;
  const to = wanted && prefs.on ? MUSIC_LEVEL * prefs.volume * prefs.volume : 0;
  gain.gain.setTargetAtTime(to, gain.context.currentTime, tc);
}

/**
 * Fades the music in or out. The track keeps running silently under the singing, so it
 * comes back mid-tune instead of starting over every round. Needs unlockAudio() first.
 */
export async function playMusic(on: boolean) {
  wanted = on;
  const ctx = audioContext();
  if (gain || !ctx) {
    // Out fast, before the first note; back in gently.
    level(on ? 0.5 : 0.12);
    return;
  }
  if (!on || loading) return;
  loading = true;
  try {
    const r = await fetch(TRACK.url);
    if (!r.ok) return;
    const data = await r.arrayBuffer();
    const buffer = await new Promise<AudioBuffer>((res, rej) => { ctx.decodeAudioData(data, res, rej); });
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = TRACK.loopStart;
    src.loopEnd = TRACK.loopEnd;
    gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(ctx.destination);
    src.start();
    level(0.3);
  } catch { /* no music is fine; the game goes on */ } finally {
    loading = false;
  }
}
