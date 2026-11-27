// Cloudflare Worker: routes requests and hosts one Durable Object per game room.
import { DurableObject } from "cloudflare:workers";
import { createGame, isVip, nextDeadline, reduce, viewFor } from "../shared/engine";
import { CODE_LETTERS, isRoomCode, REACTIONS, type ClientMessage, type ServerMessage } from "../shared/protocol";
import type { Action, GameState } from "../shared/types";

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
}

type Attachment = { role: "host" | "player"; playerId: string | null; token: string | null };

/** Rooms nobody is connected to are deleted this long after their last action. */
const IDLE_CLEANUP_MS = 2 * 60 * 60 * 1000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const HISTORY_LIMIT = 15;
/** Actions the VIP can undo. Lobby and connection changes are not undone. */
const UNDOABLE = new Set<Action["type"]>([
  "roll", "pickSinger", "singing", "judge", "finalePick", "speedCheck", "speedConfirm", "skipCard", "tick",
]);

const ID_RE = /^[A-Za-z0-9_-]{8,48}$/;

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
}

export class Room extends DurableObject<Env> {
  private game: GameState | null = null;
  private tokens: Record<string, string> = {};
  private history: { state: GameState; at: number }[] = [];
  private lastActivity = Date.now();
  private lastReaction = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.game = (await ctx.storage.get<GameState>("state")) ?? null;
      this.tokens = (await ctx.storage.get<Record<string, string>>("tokens")) ?? {};
      this.history = (await ctx.storage.get<{ state: GameState; at: number }[]>("history")) ?? [];
      this.lastActivity = (await ctx.storage.get<number>("lastActivity")) ?? Date.now();
    });
  }

  /** Creates the game in this room. Returns false if the code is already taken. */
  async init(code: string): Promise<boolean> {
    if (this.game) return false;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.game = createGame(code, seed);
    this.lastActivity = Date.now();
    await this.save();
    await this.schedule();
    return true;
  }

  async info() {
    if (!this.game) return { exists: false as const };
    return {
      exists: true as const,
      phase: this.game.phase,
      players: Object.values(this.game.players).filter((p) => p.team !== null).length,
    };
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (!this.game) return new Response("No such room", { status: 404 });
    const url = new URL(request.url);
    const role = url.searchParams.get("role") === "host" ? "host" : "player";
    const pid = url.searchParams.get("pid");
    const token = url.searchParams.get("token");

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    if (role === "player") {
      if (!pid || !token || !ID_RE.test(pid) || !ID_RE.test(token)) {
        this.send(server, { t: "closed", reason: "Bad player id." });
        server.close(4000, "bad id");
        return new Response(null, { status: 101, webSocket: client });
      }
      if (this.tokens[pid] && this.tokens[pid] !== token) {
        this.send(server, { t: "closed", reason: "That seat belongs to another phone." });
        server.close(4001, "token mismatch");
        return new Response(null, { status: 101, webSocket: client });
      }
    }
    const att: Attachment = { role, playerId: role === "player" ? pid : null, token: role === "player" ? token : null };
    server.serializeAttachment(att);

    if (att.playerId && this.game.players[att.playerId]) {
      await this.apply({ type: "connect", playerId: att.playerId });
    }
    this.sendState(server, att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES || !this.game) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Attachment;
    switch (msg.t) {
      case "ping":
        this.send(ws, { t: "pong", c: Number(msg.c) || 0, s: Date.now() });
        return;
      case "react": {
        if (!att.playerId || !REACTIONS.includes(msg.emoji)) return;
        const p = this.game.players[att.playerId];
        const last = this.lastReaction.get(att.playerId) ?? 0;
        if (!p || Date.now() - last < 700) return;
        this.lastReaction.set(att.playerId, Date.now());
        this.broadcastRaw({ t: "react", emoji: msg.emoji, name: p.name, color: p.color });
        return;
      }
      case "join": {
        if (att.role !== "player" || !att.playerId || !att.token) return;
        if (!this.tokens[att.playerId]) {
          this.tokens[att.playerId] = att.token;
          await this.ctx.storage.put("tokens", this.tokens);
        }
        await this.apply({ type: "join", playerId: att.playerId, name: msg.name, color: msg.color, hat: msg.hat, team: msg.team }, ws);
        return;
      }
      case "act": {
        if (att.role !== "player" || !att.playerId || !this.game.players[att.playerId]) return;
        const action = { ...(msg.action ?? {}), playerId: att.playerId } as Action;
        if (action.type === "tick" || action.type === "join" || action.type === "connect" || action.type === "disconnect") return;
        await this.apply(action, ws);
        return;
      }
      case "undo": {
        if (!att.playerId || !isVip(this.game, att.playerId)) {
          this.send(ws, { t: "error", message: "Only the VIP can undo." });
          return;
        }
        await this.undo(ws);
        return;
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    await this.onSocketGone(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.onSocketGone(ws);
  }

  private async onSocketGone(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att?.playerId || !this.game?.players[att.playerId]) return;
    const stillHere = this.ctx.getWebSockets().some((other) => {
      if (other === ws || other.readyState !== WebSocket.OPEN) return false;
      return (other.deserializeAttachment() as Attachment | null)?.playerId === att.playerId;
    });
    if (!stillHere) await this.apply({ type: "disconnect", playerId: att.playerId });
  }

  async alarm() {
    const now = Date.now();
    if (!this.game) return;
    const open = this.ctx.getWebSockets().length;
    if (now - this.lastActivity >= IDLE_CLEANUP_MS && open === 0) {
      await this.ctx.storage.deleteAll();
      this.game = null;
      return;
    }
    // Catch up on every deadline that has passed (normally just one).
    for (let i = 0; i < 10; i++) {
      const due = nextDeadline(this.game);
      if (due === null || due > Date.now()) break;
      const before = this.game.seq;
      await this.apply({ type: "tick" });
      if (this.game.seq === before) break;
    }
    await this.schedule();
  }

  // ------------------------------------------------------------ internals

  private async apply(action: Action, ws?: WebSocket) {
    if (!this.game) return;
    const now = Date.now();
    const prev = this.game;
    const result = reduce(prev, action, now);
    if (result.error) {
      if (ws) this.send(ws, { t: "error", message: result.error });
      return;
    }
    if (result.state === prev) return;
    if (UNDOABLE.has(action.type)) {
      this.history.push({ state: prev, at: now });
      if (this.history.length > HISTORY_LIMIT) this.history.shift();
    }
    if (action.type === "start" || action.type === "playAgain" || action.type === "endGame") this.history = [];
    this.game = result.state;
    if (action.type !== "tick" && action.type !== "disconnect") this.lastActivity = now;
    await this.save();
    await this.schedule();
    this.broadcastState();
  }

  private async undo(ws: WebSocket) {
    const entry = this.history.pop();
    if (!entry || !this.game) {
      this.send(ws, { t: "error", message: "Nothing to undo." });
      return;
    }
    const restored = structuredClone(entry.state);
    // Keep who is here now; pause so the clock resumes from where it was.
    restored.players = this.game.players;
    restored.vipId = this.game.vipId;
    restored.paused = restored.phase === "lobby" || restored.phase === "gameOver" ? null : { at: entry.at };
    restored.caption = "Undone. The VIP can resume when ready.";
    restored.seq = this.game.seq + 1;
    this.game = restored;
    this.lastActivity = Date.now();
    await this.save();
    await this.schedule();
    this.broadcastState();
  }

  private async save() {
    await this.ctx.storage.put({
      state: this.game,
      history: this.history,
      lastActivity: this.lastActivity,
    });
  }

  private async schedule() {
    if (!this.game) return;
    const due = nextDeadline(this.game);
    const cleanup = this.lastActivity + IDLE_CLEANUP_MS;
    await this.ctx.storage.setAlarm(due !== null ? Math.min(due, cleanup) : cleanup);
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already gone */
    }
  }

  private sendState(ws: WebSocket, att: Attachment) {
    if (!this.game) return;
    const viewer = att.role === "host" ? "host" : att.playerId ?? "host";
    const you = att.playerId && this.game.players[att.playerId] ? att.playerId : null;
    this.send(ws, {
      t: "state",
      state: viewFor(this.game, viewer),
      you,
      serverNow: Date.now(),
      canUndo: this.history.length > 0,
    });
  }

  private broadcastState() {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att) this.sendState(ws, att);
    }
  }

  private broadcastRaw(msg: ServerMessage) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const roomStub = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        if (await roomStub(env, code).init(code)) return json({ code });
      }
      return json({ error: "Couldn't find a free room code. Try again." }, 503);
    }

    const info = url.pathname.match(/^\/api\/rooms\/([A-Za-z]{4})$/);
    if (info && request.method === "GET") {
      const code = info[1].toUpperCase();
      if (!isRoomCode(code)) return json({ exists: false });
      return json(await roomStub(env, code).info());
    }

    const ws = url.pathname.match(/^\/ws\/([A-Za-z]{4})$/);
    if (ws) {
      const code = ws[1].toUpperCase();
      if (!isRoomCode(code)) return new Response("Bad room code", { status: 400 });
      return roomStub(env, code).fetch(request);
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
