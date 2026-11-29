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

/** Heartbeat: the room's auto-response answers "ping" with "pong" without waking up. */
const PING_EVERY_MS = 30_000;
/** No pong within this long after a ping means the connection is dead (a phone that slept, say). */
const PONG_TIMEOUT_MS = 10_000;
/** A connection must stay up this long before the retry backoff starts over. */
const STABLE_AFTER_MS = 10_000;
/** Reconnect waits 1s, 2s, 4s, ... up to 30s, with jitter so screens don't retry in lockstep. */
const backoff = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt) * (0.75 + Math.random() * 0.5);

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
  const queue = useRef<ClientMessage[]>([]);
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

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
      setStatus("connecting");
      // Each sample is (server time - local time - one-way delay); the largest is the most accurate.
      let bestOffset = -Infinity;
      let pingTimer: ReturnType<typeof setInterval> | undefined;
      let pongTimer: ReturnType<typeof setTimeout> | undefined;
      let stableTimer: ReturnType<typeof setTimeout> | undefined;

      ws.onopen = () => {
        setStatus("open");
        stableTimer = setTimeout(() => { attempt = 0; }, STABLE_AFTER_MS);
        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send("ping");
          clearTimeout(pongTimer);
          pongTimer = setTimeout(() => ws.close(4999, "no pong"), PONG_TIMEOUT_MS);
        }, PING_EVERY_MS);
        for (const m of queue.current.splice(0)) ws.send(JSON.stringify(m));
      };
      ws.onmessage = (ev) => {
        if (ev.data === "pong") {
          clearTimeout(pongTimer);
          return;
        }
        const msg = JSON.parse(ev.data) as ServerMessage;
        if (msg.t === "state") {
          const sample = msg.serverNow - Date.now();
          if (sample > bestOffset) {
            bestOffset = sample;
            offset.current = sample;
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
          stopped = true;
          setFatal(msg.reason);
          setStatus("gone");
        }
      };
      ws.onclose = (ev) => {
        clearInterval(pingTimer);
        clearTimeout(pongTimer);
        clearTimeout(stableTimer);
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        // 4000-4998: the server said stop (room gone, seat taken). Anything else: try again later.
        if (ev.code >= 4000 && ev.code <= 4998) {
          setStatus("gone");
          return;
        }
        setStatus("closed");
        retryTimer = setTimeout(connect, backoff(attempt++));
      };
    };

    connect();
    // Coming back to the tab or the network: reconnect now instead of waiting out the backoff.
    const wake = () => {
      if (document.visibilityState !== "visible" || stopped || live()) return;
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
    };
  }, [code, paramKey]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else queue.current.push(msg);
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
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
      } catch {
        /* not allowed right now */
      }
    };
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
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
