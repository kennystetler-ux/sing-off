import type { GameView, Player, TeamId } from "../../../shared/types";
import { WORD_COLORS } from "../../../shared/types";

export const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};

export function Die({ value, size, rolling = false }: { value: number | null; size: string; rolling?: boolean }) {
  const pips = value ? PIPS[value] : [];
  return (
    <span className={`die${rolling ? " rolling" : ""}`} style={{ fontSize: size }} key={rolling ? `r${value}` : undefined}>
      {Array.from({ length: 9 }, (_, i) => (pips.includes(i) ? <i key={i} /> : <span key={i} />))}
    </span>
  );
}

export function TimerRing({ seconds, total, size = "14vw" }: { seconds: number; total: number; size?: string }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  const low = seconds <= 10;
  return (
    <div className={`timer${low ? " low" : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id="timerGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffe39a" /><stop offset="1" stopColor="#b8801f" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} fill="#1a0407" stroke="#2c0a10" strokeWidth="10" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={low ? "#e5484d" : "url(#timerGold)"} strokeWidth="8"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.25s linear" }} />
      </svg>
      <div className="num">{Math.ceil(seconds)}</div>
    </div>
  );
}

/** Team names are usually plural ("The Crooners sing"), but not always ("Team Rocket sings"). */
export const verb = (teamName: string, one: string, many: string) => (/s$/i.test(teamName.trim()) ? many : one);

export const teamMembers = (s: GameView, t: TeamId): Player[] =>
  Object.values(s.players).filter((p) => p.team === t).sort((a, b) => a.joinedAt - b.joinedAt);

export const wordColor = (i: number | null | undefined) => (i === null || i === undefined ? "#ffffff" : WORD_COLORS[i].hex);

/** Time to use for countdowns: frozen at the pause moment while paused. */
export const clockNow = (s: GameView, now: number) => (s.paused ? s.paused.at : now);
