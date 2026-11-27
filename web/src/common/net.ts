// WebSocket connection to a room, with reconnects and server clock sync.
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

export function useRoom(code: string | null, params: Record<string, string>): RoomConn {
  const [state, setState] = useState<GameView | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [status, setStatus] = useState<RoomConn["status"]>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const offset = useRef(0);
  const bestRtt = useRef(Infinity);
  const queue = useRef<ClientMessage[]>([]);
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    let retry = 0;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const qs = new URLSearchParams(JSON.parse(paramKey)).toString();
      const ws = new WebSocket(`${proto}://${location.host}/ws/${code}?${qs}`);
      wsRef.current = ws;
      setStatus("connecting");

      ws.onopen = () => {
        retry = 0;
        setStatus("open");
        bestRtt.current = Infinity;
        const ping = () => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: "ping", c: Date.now() }));
        ping();
        setTimeout(ping, 500);
        setTimeout(ping, 1500);
        pingTimer = setInterval(ping, 15000);
        for (const m of queue.current.splice(0)) ws.send(JSON.stringify(m));
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMessage;
        if (msg.t === "state") {
          if (bestRtt.current === Infinity) offset.current = msg.serverNow - Date.now();
          setState(msg.state);
          setYou(msg.you);
          setCanUndo(msg.canUndo);
        } else if (msg.t === "pong") {
          const now = Date.now();
          const rtt = now - msg.c;
          if (rtt < bestRtt.current) {
            bestRtt.current = rtt;
            offset.current = msg.s + rtt / 2 - now;
          }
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
        if (stopped) return;
        if (ev.code === 1006 || ev.code === 1000 || ev.code === 1001 || ev.code === 1011 || ev.code === 1012) {
          setStatus("closed");
          retry++;
          retryTimer = setTimeout(connect, Math.min(8000, 400 * 2 ** retry));
        } else {
          setStatus("gone");
        }
      };
    };

    connect();
    const onVisible = () => {
      if (document.visibilityState === "visible" && wsRef.current?.readyState !== WebSocket.OPEN && !stopped) {
        clearTimeout(retryTimer);
        connect();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(pingTimer);
      clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      wsRef.current?.close();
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
