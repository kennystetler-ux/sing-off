// WebSocket connection to a room: one socket, server-pushed state, backoff reconnects, free heartbeats.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import type { GameView } from "../../../shared/types";

export interface Reaction {
  id: number;
  emoji: string;
  name: string;
  color: string;
  x: number;
}

export interface RoomConn {
  state: GameView | null;
  you: string | null;
  canUndo: boolean;
  status: "connecting" | "open" | "closed" | "gone";
  error: string | null;
  fatal: string | null;
  reactions: Reaction[];
  send: (msg: ClientMessage) => void;
  /** Server time now, in ms. */
  now: () => number;
  clearError: () => void;
}

/**
 * Heartbeat: the room's auto-response answers "ping" with "pong" without waking up. Quicker than the guide's 30s
 * on purpose, so a Wi-Fi drop is noticed fast. At worst (20 pings = 1 request) that's 600 requests in a 3-hour night.
 */
const PING_EVERY_MS = 10_000;
/** Nothing back within this long after a ping means the connection is dead (a Wi-Fi drop, say). */
const PONG_TIMEOUT_MS = 5_000;
/** The same, just after the phone wakes or the network returns, when a dead connection is likely. */
const WAKE_TIMEOUT_MS = 3_000;
/** A connection still not open after this long is given up; browsers can wait minutes. */
const OPEN_TIMEOUT_MS = 8_000;
/** A connection must stay up this long before the retry backoff starts over. */
const STABLE_AFTER_MS = 10_000;
/** Reconnect waits 1s, 2s, 4s, then every 5s for the first two minutes of an outage, then up to 30s. */
const BRISK_FOR_MS = 120_000;
/** Jitter keeps screens from retrying in lockstep. */
const backoff = (attempt: number, outageMs: number) =>
  Math.min(outageMs < BRISK_FOR_MS ? 5_000 : 30_000, 1000 * 2 ** attempt) * (0.75 + Math.random() * 0.5);

/**
 * Taps made while the connection is down wait here, with the moment of the game they were meant for. They're sent only
 * if the game is still at that moment: "Next", tapped three times during a blip, must not skip three screens later.
 */
interface Waiting { msg: ClientMessage; moment: string }
const momentOf = (s: GameView) => [s.phase, s.cardsUsed, s.control, s.round?.turn, s.round?.turnStartedAt, s.round?.songs.length, !!s.paused].join("/");

/** JSON from the server, or an error once `ms` is up. Without a limit, a dead network can leave a button stuck for minutes. */
export async function ask<T>(path: string, init: RequestInit = {}, ms = 10_000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return (await (await fetch(path, { ...init, signal: ctl.signal })).json()) as T;
  } catch {
    throw new Error("Can't reach the game. Check the Wi-Fi and try again.");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One WebSocket to a room, kept open. The server pushes the full state on every change and
 * on every (re)connect; this never polls. See REALTIME-GUIDE.md for the rules it follows.
 */
export function useRoom(code: string | null, params: Record<string, string>): RoomConn {
  const [state, setState] = useState<GameView | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [status, setStatus] = useState<RoomConn["status"]>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  /** Server clock minus local clock, estimated from state messages (no extra requests). */
  const offset = useRef(0);
  const queue = useRef<Waiting[]>([]);
  /** The moment on screen, and whether this connection has brought the game up to date yet. */
  const moment = useRef("");
  const ready = useRef(false);
  const checkNow = useRef<() => void>(() => {});
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    let attempt = 0;
    let downSince: number | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    /** For the current socket: ask for a sign of life, or drop it without waiting. */
    let check: (withinMs: number) => void = () => {};
    let drop: () => void = () => {};
    setStatus("connecting");

    const live = () => {
      const ws = wsRef.current;
      return !!ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN);
    };

    const connect = () => {
      if (stopped || live()) return; // one socket per screen, never two
      clearTimeout(retryTimer);
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const qs = new URLSearchParams(JSON.parse(paramKey)).toString();
      const ws = new WebSocket(`${proto}://${location.host}/ws/${code}?${qs}`);
      wsRef.current = ws;
      // Each sample is (server time - local time - one-way delay); the largest is the most accurate.
      let bestOffset = -Infinity;
      let pingTimer: ReturnType<typeof setInterval> | undefined;
      let pongTimer: ReturnType<typeof setTimeout> | undefined;
      let pongDue = Infinity;
      const alive = () => { clearTimeout(pongTimer); pongDue = Infinity; };
      let stableTimer: ReturnType<typeof setTimeout> | undefined;

      const ended = (code: number) => {
        clearInterval(pingTimer);
        alive();
        clearTimeout(stableTimer);
        clearTimeout(openTimer);
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        ready.current = false;
        if (stopped) return;
        // 4000-4998: the server said stop (room gone, seat taken). Anything else: try again later.
        if (code >= 4000 && code <= 4998) {
          setStatus("gone");
          return;
        }
        setStatus("closed");
        downSince ??= Date.now();
        retryTimer = setTimeout(connect, backoff(attempt++, Date.now() - downSince));
      };
      // Closing a dead connection politely waits on the dead network, so stop listening and move on.
      const giveUp = () => {
        ws.onopen = ws.onmessage = ws.onclose = null;
        ws.close();
        ended(4999);
      };
      const openTimer = setTimeout(giveUp, OPEN_TIMEOUT_MS);
      drop = giveUp;
      check = (withinMs) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send("ping");
        // Already waiting for an answer: more taps mustn't put off the verdict.
        const due = Date.now() + withinMs;
        if (due >= pongDue) return;
        clearTimeout(pongTimer);
        pongDue = due;
        pongTimer = setTimeout(giveUp, withinMs);
      };
      checkNow.current = () => check(PONG_TIMEOUT_MS);

      ws.onopen = () => {
        clearTimeout(openTimer);
        setStatus("open");
        stableTimer = setTimeout(() => { attempt = 0; downSince = null; }, STABLE_AFTER_MS);
        pingTimer = setInterval(() => check(PONG_TIMEOUT_MS), PING_EVERY_MS);
      };
      ws.onmessage = (ev) => {
        alive(); // anything from the server proves the connection works
        if (ev.data === "pong") return;
        const msg = JSON.parse(ev.data) as ServerMessage;
        if (msg.t === "state") {
          const sample = msg.serverNow - Date.now();
          if (sample > bestOffset) {
            bestOffset = sample;
            offset.current = sample;
          }
          moment.current = momentOf(msg.state);
          if (!ready.current) {
            ready.current = true;
            for (const w of queue.current.splice(0)) if (w.msg.t === "join" || w.moment === moment.current) ws.send(JSON.stringify(w.msg));
          }
          setState(msg.state);
          setYou(msg.you);
          setCanUndo(msg.canUndo);
        } else if (msg.t === "error") {
          setError(msg.message);
        } else if (msg.t === "react") {
          const r: Reaction = { id: Math.random(), emoji: msg.emoji, name: msg.name, color: msg.color, x: 5 + Math.random() * 85 };
          setReactions((rs) => [...rs.slice(-20), r]);
          setTimeout(() => setReactions((rs) => rs.filter((x) => x.id !== r.id)), 3200);
        } else if (msg.t === "closed") {
          // The room is done with this screen: stop, and close our end so nothing lingers.
          stopped = true;
          setFatal(msg.reason);
          setStatus("gone");
          ws.close(1000, "done");
        }
      };
      ws.onclose = (ev) => ended(ev.code);
    };

    connect();
    // Coming back to the tab or the network: reconnect now instead of waiting out the backoff.
    const wake = (ev: Event) => {
      if (document.visibilityState !== "visible" || stopped) return;
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) return check(WAKE_TIMEOUT_MS); // it may have died meanwhile
      if (ws?.readyState === WebSocket.CONNECTING) {
        if (ev.type !== "online") return;
        drop(); // this attempt began on the old network
      }
      attempt = 0;
      connect();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      wsRef.current?.close(1000, "leaving");
      wsRef.current = null;
      ready.current = false;
    };
  }, [code, paramKey]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && ready.current) {
      ws.send(JSON.stringify(msg));
      checkNow.current(); // a tap is when a dead connection matters most
      return;
    }
    const w = { msg, moment: moment.current };
    if (!queue.current.some((q) => JSON.stringify(q) === JSON.stringify(w))) queue.current.push(w); // tapped twice, wanted once
  }, []);

  const now = useCallback(() => Date.now() + offset.current, []);
  const clearError = useCallback(() => setError(null), []);

  return { state, you, canUndo, status, error, fatal, reactions, send, now, clearError };
}

/** Re-renders every `ms` while `active`, for countdowns. */
export function useTicker(active: boolean, ms = 100) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
}

/** Keeps the screen awake while the page is visible. */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const request = async () => {
      try {
        const got = await navigator.wakeLock.request("screen");
        if (over) void got.release().catch(() => {});
        else lock = got;
      } catch {
        /* not allowed right now */
      }
    };
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, [enabled]);
}

/** Seconds left until `deadline` (server time), or the frozen amount. */
export function secondsLeft(now: number, deadline: number | null, frozenMs: number | null): number {
  if (deadline) return Math.max(0, (deadline - now) / 1000);
  if (frozenMs !== null) return frozenMs / 1000;
  return 0;
}
