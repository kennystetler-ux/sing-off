// Big moments: spray-paint graffiti, rubber stamps and confetti, plus a hook that
// spots the moments worth celebrating by comparing one game state with the next.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GameView, TeamId } from "../../../shared/types";

export type MomentKind = "accepted" | "rejected" | "roundOver" | "finale" | "win";
export interface Moment {
  id: number;
  kind: MomentKind;
  /** The team the moment is about: who sang, who won the round or game, who reached the finale. */
  team: TeamId;
  /** The singer, for accepted songs. */
  name?: string;
  reason?: "stumped" | "finaleFailed" | "speedFailed";
}

const DURATION: Record<MomentKind, number> = { accepted: 2400, rejected: 1500, roundOver: 3200, finale: 2600, win: 5200 };

/** What changed between two states that deserves a moment. */
export function detectMoments(p: GameView, s: GameView): Omit<Moment, "id">[] {
  const out: Omit<Moment, "id">[] = [];
  const pr = p.round;
  const r = s.round;
  // Accepting the finale sing-off song moves straight on to the speed round.
  if (p.phase === "judge" && s.phase === "speed" && pr) {
    const singer = pr.pendingPlayerId ? p.players[pr.pendingPlayerId]?.name : undefined;
    out.push({ kind: "accepted", team: pr.turn, name: singer });
  }
  if (p.phase === "judge" && s.phase === "sing" && pr && r && !s.paused) {
    if (r.turn !== pr.turn) {
      const singer = pr.pendingPlayerId ? p.players[pr.pendingPlayerId]?.name : undefined;
      out.push({ kind: "accepted", team: pr.turn, name: singer });
    } else {
      out.push({ kind: "rejected", team: pr.turn });
    }
  }
  if (p.phase === "speedConfirm" && s.phase === "speed" && pr?.finale) out.push({ kind: "rejected", team: pr.finale.team });
  if (s.phase === "roundOver" && p.phase !== "roundOver" && r?.result) out.push({ kind: "roundOver", team: r.result.winner, reason: r.result.reason });
  if (s.phase === "finalePick" && p.phase !== "finalePick" && r?.finale) out.push({ kind: "finale", team: r.finale.team });
  if (s.phase === "gameOver" && p.phase !== "gameOver" && s.winner !== null) out.push({ kind: "win", team: s.winner });
  return out;
}

/** The moments playing right now; each clears itself when its animation is done. */
export function useMoments(s: GameView | null, keep: (m: Omit<Moment, "id">) => boolean = () => true): Moment[] {
  const prev = useRef<GameView | null>(null);
  const nextId = useRef(1);
  const [live, setLive] = useState<Moment[]>([]);
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!p || !s) return;
    const fresh = detectMoments(p, s).filter(keep).map((m) => ({ ...m, id: nextId.current++ }));
    if (fresh.length === 0) return;
    setLive((cur) => [...cur.filter((m) => !fresh.some((f) => f.kind === m.kind)), ...fresh]);
    for (const m of fresh) setTimeout(() => setLive((cur) => cur.filter((x) => x.id !== m.id)), DURATION[m.kind]);
    // `keep` is a filter supplied by the screen; only the state should re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);
  return live;
}

const CHEERS = ["NAILED IT!", "BRAVO!", "SO GOOD!", "ON KEY!", "WHAT A VOICE!", "SING IT!", "OH YEAH!"];
export const pickCheer = (id: number) => CHEERS[id % CHEERS.length];

/** Spray-painted tag: the text sprays on left to right, drips run, then it fades. */
export function Graffiti({ text, sub, color, rotate = -6, size = "8vw", life = 2600 }: {
  text: string; sub?: string; color: string; rotate?: number; size?: string; life?: number;
}) {
  // Drips under a few letters, fixed per tag so they don't jump on re-render.
  const drips = useMemo(() => Array.from({ length: 6 }, (_, i) => ({
    left: 8 + i * 15 + Math.random() * 8, h: 0.25 + Math.random() * 0.45, delay: 0.45 + Math.random() * 0.4,
  })), []);
  return (
    <div className="graffiti" style={{ "--c": color, "--rot": `${rotate}deg`, "--life": `${life}ms`, fontSize: size } as CSSProperties}>
      <div className="g-tag">
        <span className="g-text">{text}</span>
        {drips.map((d, i) => (
          <i key={i} className="g-drip" style={{ left: `${d.left}%`, "--h": `${d.h}em`, animationDelay: `${d.delay}s` } as CSSProperties} />
        ))}
      </div>
      {sub && <div className="g-sub">{sub}</div>}
    </div>
  );
}

/** A rubber stamp that slams down: NOPE!, STUMPED!, GRAND FINALE. */
export function Stamp({ text, tone = "red", size = "7vw", life = 1500 }: { text: string; tone?: "red" | "gold"; size?: string; life?: number }) {
  return (
    <div className={`stamp ${tone}`} style={{ fontSize: size, "--life": `${life}ms` } as CSSProperties}>
      <span>{text}</span>
    </div>
  );
}

/** A burst of confetti from a point (percentages of the layer). */
export function Confetti({ colors, x = 50, y = 40, count = 70, spread = 1 }: { colors: string[]; x?: number; y?: number; count?: number; spread?: number }) {
  const bits = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const power = (0.4 + Math.random() * 0.6) * spread;
    return {
      color: colors[i % colors.length],
      dx: Math.cos(angle) * 38 * power,
      up: Math.sin(angle) * 34 * power,
      fall: 40 + Math.random() * 45,
      rot: (Math.random() - 0.5) * 1080,
      delay: Math.random() * 0.15,
      w: 0.5 + Math.random() * 0.7,
      round: Math.random() < 0.25,
    };
  }), [colors, count, spread]);
  return (
    <div className="confetti" style={{ left: `${x}%`, top: `${y}%` }}>
      {bits.map((b, i) => (
        <i key={i} style={{
          background: b.color, width: `${b.w}vw`, height: b.round ? `${b.w}vw` : `${b.w * 0.45}vw`, borderRadius: b.round ? "50%" : "0.1vw",
          animationDelay: `${b.delay}s`, "--dx": `${b.dx}vw`, "--up": `${b.up}vh`, "--fall": `${b.fall}vh`, "--rot": `${b.rot}deg`,
        } as CSSProperties} />
      ))}
    </div>
  );
}
