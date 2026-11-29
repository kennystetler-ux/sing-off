// Messages between screens and the room server.
import type { Action, GameView, Hat, TeamId } from "./types";

/** An action as a phone sends it: the server fills in playerId from the connection. */
export type ClientAction = Action extends infer A
  ? A extends { playerId: string } ? Omit<A, "playerId"> : never
  : never;

export type ClientMessage =
  | { t: "join"; name: string; color: string; hat: Hat; team?: TeamId }
  | { t: "act"; action: ClientAction }
  | { t: "undo" }
  | { t: "react"; emoji: string };
// Heartbeats are the plain text "ping"; the room's auto-response answers "pong" without waking it.

export type ServerMessage =
  | { t: "state"; state: GameView; you: string | null; serverNow: number; canUndo: boolean }
  | { t: "error"; message: string }
  | { t: "react"; emoji: string; name: string; color: string }
  | { t: "closed"; reason: string };

export const REACTIONS = ["👏", "😂", "🔥", "😱", "🎤", "💯", "🙌", "😬"];

/** Room codes: four consonants, no look-alikes, so no accidental words. */
export const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
export const isRoomCode = (c: string) => /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(c);
