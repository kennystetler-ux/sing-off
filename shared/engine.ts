// The game engine: a pure function (state, action, now) -> new state.
// No I/O and no real randomness (a seeded generator lives in the state), so
// every rule can be unit-tested and every action can be undone.
import { CARD_INDEX, CARDS } from "./deck";
import { LINES, fill, type LineKey } from "./captions";
import {
  DEFAULT_SETTINGS, HATS, PLAYER_COLORS, SETTING_LIMITS, SHOWDOWN_RATES, TEAM_PRESETS, WORD_COLORS,
  type Action, type Award, type Card, type GameState, type GameView, type Player, type Round,
  type Settings, type Space, type TeamId,
} from "./types";

export const MAX_PLAYERS = 40;
const MOVE_BASE_MS = 2300; // the TV throws the die (1.7 s) before tokens walk
const MOVE_STEP_MS = 320;
const REVEAL_MS = 3500;
const ROUND_OVER_MS = 5000;
const INITIATIVE_RESULT_MS = 3500;
const SPEED_CONFIRM_MIN_S = 6;

export type Result = { state: GameState; error?: string };

// ---------------------------------------------------------------- creation

export function createGame(code: string, seed: number): GameState {
  return {
    v: 1,
    code,
    seq: 0,
    rng: seed >>> 0 || 1,
    phase: "lobby",
    phaseEndsAt: null,
    paused: null,
    vipId: null,
    players: {},
    teams: [
      { name: TEAM_PRESETS[0].name, color: TEAM_PRESETS[0].color, captainId: null, position: 0 },
      { name: TEAM_PRESETS[1].name, color: TEAM_PRESETS[1].color, captainId: null, position: 0 },
    ],
    settings: structuredClone(DEFAULT_SETTINGS),
    board: [],
    deck: [],
    customCards: [],
    cardsUsed: 0,
    control: null,
    initiative: [null, null],
    lastRoll: null,
    round: null,
    winner: null,
    caption: LINES.lobby[0],
    stats: { players: {}, teams: [{ roundsWon: 0, songs: 0 }, { roundsWon: 0, songs: 0 }] },
    awards: null,
  };
}

// ---------------------------------------------------------------- helpers

export const other = (t: TeamId): TeamId => (t === 0 ? 1 : 0);
export const finaleIndex = (s: GameState) => s.board.length - 1;

function rand(s: GameState): number {
  // mulberry32
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (s: GameState, n: number) => Math.floor(rand(s) * n);
function shuffle<T>(s: GameState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(s, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function say(s: GameState, key: LineKey, vars: Record<string, string> = {}) {
  const pool = LINES[key];
  s.caption = fill(pool[randInt(s, pool.length)], vars);
}
const teamName = (s: GameState, t: TeamId) => s.teams[t].name;

export function teamPlayers(s: GameState, t: TeamId): Player[] {
  return Object.values(s.players)
    .filter((p) => p.team === t)
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

function ensureCaptains(s: GameState) {
  for (const t of [0, 1] as TeamId[]) {
    const cap = s.teams[t].captainId;
    if (!cap || s.players[cap]?.team !== t) {
      s.teams[t].captainId = teamPlayers(s, t)[0]?.id ?? null;
    }
  }
}

/** The parts of the game the permission checks need (works on a view too). */
export type Who = Pick<GameState, "players" | "teams" | "settings" | "vipId">;

export function isVip(s: Who, id: string): boolean {
  if (s.vipId === id) return true;
  // If the VIP's phone is gone, any connected player can use VIP controls.
  return !!s.vipId && !s.players[s.vipId]?.connected && !!s.players[id]?.connected;
}

/** Captain of team t, the VIP, or anyone on t when the captain is offline. */
export function canCaptain(s: Who, id: string, t: TeamId): boolean {
  const p = s.players[id];
  if (!p) return false;
  if (s.teams[t].captainId === id) return true;
  if (isVip(s, id)) return true;
  const cap = s.teams[t].captainId;
  return p.team === t && (!cap || !s.players[cap]?.connected);
}

/** Who may accept or reject the judged team's song. Nobody judges their own team. */
export function canJudge(s: Who, id: string, judgedTeam: TeamId): boolean {
  const p = s.players[id];
  if (!p || p.team === judgedTeam) return false;
  if (s.settings.judge === "vip") return isVip(s, id) || (!!s.vipId && s.players[s.vipId]?.team === judgedTeam && canCaptain(s, id, other(judgedTeam)));
  return canCaptain(s, id, other(judgedTeam));
}

export function allCards(s: GameState): Card[] {
  return [...CARDS, ...s.customCards];
}
function cardById(s: GameState, id: string): Card | undefined {
  return CARD_INDEX[id] ?? s.customCards.find((c) => c.id === id);
}

function clamp(n: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : fallback;
  return Math.min(hi, Math.max(lo, v));
}

function cleanName(raw: string, max = 16): string {
  return String(raw ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

// ---------------------------------------------------------------- board & cards

export function buildBoard(s: GameState): Space[] {
  const n = s.settings.boardLength;
  // Rooms saved before this setting existed have no value: treat them as "few".
  const rate = SHOWDOWN_RATES[s.settings.showdowns] ?? SHOWDOWN_RATES.few;
  const pvp = Math.round(n * rate);
  const tvp = Math.round(n * rate);
  const cat = Math.round(n * 0.2);
  const word = n - pvp - tvp - cat;
  const spaces: Space[] = [];
  for (let i = 0; i < word; i++) spaces.push({ type: "word", color: i % WORD_COLORS.length });
  for (let i = 0; i < cat; i++) spaces.push({ type: "category" });
  for (let i = 0; i < pvp; i++) spaces.push({ type: "pvp" });
  for (let i = 0; i < tvp; i++) spaces.push({ type: "tvp" });
  // Shuffle, then nudge apart any two special spaces that ended up side by side.
  shuffle(s, spaces);
  const special = (sp: Space) => sp.type === "pvp" || sp.type === "tvp";
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < spaces.length; i++) {
      if (special(spaces[i]) && special(spaces[i - 1])) {
        const j = spaces.findIndex((sp, k) => sp.type === "word" && k > 0 && !special(spaces[k - 1]) && !special(spaces[k + 1] ?? { type: "word" }));
        if (j >= 0) [spaces[i], spaces[j]] = [spaces[j], spaces[i]];
      }
    }
  }
  return [{ type: "start" }, ...spaces, { type: "finale" }];
}

function buildDeck(s: GameState): string[] {
  const packs = new Set(s.settings.packs);
  let ids = allCards(s).filter((c) => packs.has(c.pack)).map((c) => c.id);
  if (ids.length === 0) ids = CARDS.filter((c) => c.pack === "general").map((c) => c.id);
  return shuffle(s, ids);
}

function drawCard(s: GameState): Card {
  if (s.deck.length === 0) s.deck = buildDeck(s);
  const id = s.deck.shift()!;
  s.cardsUsed++;
  return cardById(s, id) ?? CARDS[0];
}

// ---------------------------------------------------------------- views

export function viewFor(s: GameState, viewer: string | "host"): GameView {
  const { deck: _d, rng: _r, customCards, ...rest } = s;
  const view = structuredClone(rest) as GameView;
  view.customCardCount = customCards.length;
  view.finaleOptions = null;
  if (view.round) {
    const card = view.round.card;
    view.round.card = null;
    const fin = view.round.finale;
    if (s.phase === "finalePick" && fin && card && viewer !== "host") {
      const p = s.players[viewer];
      if (p && p.team === other(fin.team)) view.finaleOptions = [...card.words];
    }
  }
  return view;
}

/** The next moment the server must wake up to advance the game. */
export function nextDeadline(s: GameState): number | null {
  if (s.paused) return null;
  const ts: number[] = [];
  if (s.phaseEndsAt) ts.push(s.phaseEndsAt);
  const r = s.round;
  if (r) {
    if ((s.phase === "sing" || s.phase === "speed") && r.deadline) ts.push(r.deadline);
    if ((s.phase === "judge" || s.phase === "speedConfirm") && r.judgeDeadline) ts.push(r.judgeDeadline);
  }
  return ts.length ? Math.min(...ts) : null;
}

// ---------------------------------------------------------------- flow

function startTurn(s: GameState, now: number) {
  const t = s.control!;
  s.round = null;
  s.phaseEndsAt = null;
  if (s.teams[t].position >= finaleIndex(s)) {
    beginFinale(s, t, now);
    return;
  }
  s.phase = "turn";
  say(s, "turn", { team: teamName(s, t) });
}

function newRound(kind: Round["kind"], team: TeamId, now: number): Round {
  return {
    kind, startedBy: team, card: null, prompt: null, singers: [null, null], needsPick: [],
    turn: team, turnStartedAt: now, deadline: null, frozenMs: null, judgeDeadline: null,
    pendingPlayerId: null, songs: [], finale: null, result: null,
  };
}

function afterMove(s: GameState, now: number) {
  const team = s.lastRoll!.team;
  const space = s.board[s.teams[team].position];
  s.phaseEndsAt = null;
  if (space.type === "finale") {
    beginFinale(s, team, now);
    return;
  }
  const kind: Round["kind"] = space.type === "category" ? "category"
    : space.type === "pvp" ? "pvp" : space.type === "tvp" ? "tvp" : "word";
  s.round = newRound(kind, team, now);
  if (kind === "pvp") {
    s.round.needsPick = [0, 1];
    s.phase = "pickSingers";
    say(s, "pvp");
  } else if (kind === "tvp") {
    s.round.needsPick = [other(team)];
    s.phase = "pickSingers";
    say(s, "tvp", { team: teamName(s, team), other: teamName(s, other(team)) });
  } else {
    reveal(s, now);
  }
}

function reveal(s: GameState, now: number) {
  const r = s.round!;
  const space = s.board[s.teams[r.startedBy].position];
  if (r.kind !== "finale") {
    r.card = drawCard(s);
    if (r.kind === "category") {
      r.prompt = { text: r.card.category, isCategory: true, color: null };
    } else {
      // Word, PvP and TvP spaces: word spaces use their own color; duel spaces pick one at random.
      const color = space.type === "word" && space.color !== undefined ? space.color : randInt(s, WORD_COLORS.length);
      r.prompt = { text: r.card.words[color], isCategory: false, color };
    }
  }
  say(s, r.prompt!.isCategory ? "category" : "word", { word: r.prompt!.text });
  s.phase = "reveal";
  s.phaseEndsAt = now + REVEAL_MS;
}

function startSinging(s: GameState, team: TeamId, ms: number, now: number) {
  const r = s.round!;
  r.turn = team;
  r.turnStartedAt = now;
  r.deadline = now + ms;
  r.frozenMs = null;
  r.judgeDeadline = null;
  r.pendingPlayerId = null;
  s.phase = "sing";
  s.phaseEndsAt = null;
}

function beginFinale(s: GameState, team: TeamId, now: number) {
  s.round = newRound("finale", team, now);
  s.round.card = drawCard(s);
  s.round.finale = { team, pickedIndex: null, items: [] };
  s.phase = "finalePick";
  s.phaseEndsAt = null;
  say(s, "finale", { team: teamName(s, team), other: teamName(s, other(team)) });
}

function stumped(s: GameState, loser: TeamId, now: number) {
  const r = s.round!;
  const winner = other(loser);
  r.deadline = null;
  if (r.kind === "finale" && r.finale) {
    if (loser === r.finale.team) {
      endRound(s, winner, "finaleFailed", now);
    } else {
      // The finale team outlasted the other team: speed round.
      r.finale.items = [
        ...r.card!.words.filter((_, i) => i !== r.finale!.pickedIndex).map((w) => ({ label: w, isCategory: false, checked: false })),
        { label: r.card!.category, isCategory: true, checked: false },
      ];
      r.turn = r.finale.team;
      r.turnStartedAt = now;
      r.deadline = now + s.settings.speedSeconds * 1000;
      s.phase = "speed";
      say(s, "speed", { team: teamName(s, r.finale.team) });
    }
    return;
  }
  endRound(s, winner, "stumped", now);
}

function endRound(s: GameState, winner: TeamId, reason: NonNullable<Round["result"]>["reason"], now: number) {
  const r = s.round!;
  const loser = other(winner);
  r.result = { winner, reason };
  r.deadline = null;
  r.judgeDeadline = null;
  s.control = winner;
  s.stats.teams[winner].roundsWon++;
  s.phase = "roundOver";
  s.phaseEndsAt = now + ROUND_OVER_MS;
  if (reason === "stumped") say(s, "stumped", { team: teamName(s, winner), loser: teamName(s, loser) });
  else if (reason === "finaleFailed") say(s, "finaleFailed", { team: teamName(s, loser), other: teamName(s, winner) });
  else say(s, "speedFailed", { team: teamName(s, loser), other: teamName(s, winner) });
}

function acceptSong(s: GameState, now: number) {
  const r = s.round!;
  const pid = r.pendingPlayerId;
  const remaining = r.frozenMs ?? 0;
  r.songs.push({ team: r.turn, playerId: pid, title: null, remainingMs: remaining });
  s.stats.teams[r.turn].songs++;
  if (pid) {
    const st = (s.stats.players[pid] ??= { songs: 0, fastestMs: null, clutch: 0 });
    st.songs++;
    const took = s.settings.singSeconds * 1000 - remaining;
    if (st.fastestMs === null || took < st.fastestMs) st.fastestMs = Math.max(0, took);
    if (remaining < 3000) st.clutch++;
  }
  const next = other(r.turn);
  say(s, "accepted", { team: teamName(s, next) });
  startSinging(s, next, s.settings.singSeconds * 1000, now);
}

function winGame(s: GameState, team: TeamId) {
  s.winner = team;
  s.phase = "gameOver";
  s.phaseEndsAt = null;
  if (s.round) {
    s.round.deadline = null;
    s.round.judgeDeadline = null;
  }
  say(s, "win", { team: teamName(s, team) });
  s.awards = computeAwards(s);
}

export function computeAwards(s: GameState): Award[] {
  const awards: Award[] = [];
  if (s.winner !== null) {
    awards.push({ title: "Champions", blurb: `${s.teams[s.winner].name} take the crown`, playerId: null, team: s.winner });
  }
  const entries = Object.entries(s.stats.players).filter(([id]) => s.players[id]);
  const best = (score: (st: (typeof entries)[number][1]) => number | null, lowWins = false) => {
    let top: [string, number] | null = null;
    for (const [id, st] of entries) {
      const v = score(st);
      if (v === null || v <= 0 && !lowWins) continue;
      if (!top || (lowWins ? v < top[1] : v > top[1])) top = [id, v];
    }
    return top;
  };
  const most = best((st) => st.songs);
  if (most) awards.push({ title: "Golden Pipes", blurb: `${most[1]} songs started`, playerId: most[0], team: s.players[most[0]].team });
  const fast = best((st) => st.fastestMs, true);
  if (fast) awards.push({ title: "Quick Draw", blurb: `started a song in ${(fast[1] / 1000).toFixed(1)} s`, playerId: fast[0], team: s.players[fast[0]].team });
  const clutch = best((st) => st.clutch);
  if (clutch) awards.push({ title: "Buzzer Beater", blurb: `${clutch[1]} save${clutch[1] > 1 ? "s" : ""} with under 3 seconds left`, playerId: clutch[0], team: s.players[clutch[0]].team });
  return awards;
}

function resetForLobby(s: GameState) {
  s.phase = "lobby";
  s.phaseEndsAt = null;
  s.paused = null;
  s.board = [];
  s.deck = [];
  s.cardsUsed = 0;
  s.control = null;
  s.initiative = [null, null];
  s.lastRoll = null;
  s.round = null;
  s.winner = null;
  s.awards = null;
  s.teams[0].position = 0;
  s.teams[1].position = 0;
  s.stats = { players: {}, teams: [{ roundsWon: 0, songs: 0 }, { roundsWon: 0, songs: 0 }] };
  say(s, "lobby");
}

// ---------------------------------------------------------------- reducer

export function reduce(prev: GameState, action: Action, now: number): Result {
  const s = structuredClone(prev);
  const fail = (error: string): Result => ({ state: prev, error });
  const pid = "playerId" in action ? action.playerId : null;
  const me = pid ? s.players[pid] : undefined;

  // While paused, only resuming (and connection bookkeeping) is allowed.
  if (s.paused && !["resume", "connect", "disconnect", "join", "tick", "endGame", "setLook"].includes(action.type)) {
    return fail("The game is paused.");
  }

  switch (action.type) {
    case "tick": {
      if (s.paused) return { state: prev };
      const r = s.round;
      if (s.phaseEndsAt && now >= s.phaseEndsAt) {
        if (s.phase === "initiativeResult") startTurn(s, now);
        else if (s.phase === "moving") afterMove(s, now);
        else if (s.phase === "reveal") startSinging(s, r!.startedBy, s.settings.singSeconds * 1000, now);
        else if (s.phase === "roundOver") startTurn(s, now);
        else s.phaseEndsAt = null;
      } else if (s.phase === "sing" && r?.deadline && now >= r.deadline) {
        stumped(s, r.turn, now);
      } else if (s.phase === "judge" && r?.judgeDeadline && now >= r.judgeDeadline) {
        acceptSong(s, now);
      } else if (s.phase === "speed" && r?.deadline && now >= r.deadline) {
        endRound(s, other(r.finale!.team), "speedFailed", now);
      } else if (s.phase === "speedConfirm" && r?.judgeDeadline && now >= r.judgeDeadline) {
        winGame(s, r.finale!.team);
      } else {
        return { state: prev };
      }
      break;
    }

    case "join": {
      const existing = s.players[action.playerId];
      const name = cleanName(action.name) || "Singer";
      const color = PLAYER_COLORS.includes(action.color) ? action.color : PLAYER_COLORS[0];
      const hat = (HATS as readonly string[]).includes(action.hat) ? action.hat : "none";
      if (existing) {
        existing.connected = true;
        existing.name = name;
        existing.color = color;
        existing.hat = hat;
        break;
      }
      if (Object.keys(s.players).length >= MAX_PLAYERS) return fail("This room is full.");
      let team: TeamId | null = null;
      if (s.phase === "lobby") {
        const sizes = [teamPlayers(s, 0).length, teamPlayers(s, 1).length];
        team = action.team ?? (sizes[0] <= sizes[1] ? 0 : 1);
      }
      s.players[action.playerId] = { id: action.playerId, name, team, color, hat, connected: true, joinedAt: now };
      if (!s.vipId && team !== null) s.vipId = action.playerId;
      ensureCaptains(s);
      break;
    }

    case "connect":
    case "disconnect": {
      if (!me) return { state: prev };
      me.connected = action.type === "connect";
      // In the lobby, hand VIP to the next connected player if the VIP leaves.
      if (action.type === "disconnect" && s.phase === "lobby" && s.vipId === me.id) {
        const nextVip = Object.values(s.players).filter((p) => p.connected && p.team !== null).sort((a, b) => a.joinedAt - b.joinedAt)[0];
        if (nextVip) s.vipId = nextVip.id;
      }
      break;
    }

    case "setLook": {
      if (!me) return fail("Unknown player.");
      if (PLAYER_COLORS.includes(action.color)) me.color = action.color;
      if ((HATS as readonly string[]).includes(action.hat)) me.hat = action.hat;
      break;
    }

    case "setTeam": {
      if (s.phase !== "lobby") return fail("Teams are locked once the game starts.");
      const targetId = action.target ?? action.playerId;
      if (targetId !== action.playerId && !isVip(s, action.playerId)) return fail("Only the VIP can move other players.");
      const target = s.players[targetId];
      if (!target) return fail("Unknown player.");
      target.team = action.team === 1 ? 1 : 0;
      if (!s.vipId) s.vipId = target.id;
      ensureCaptains(s);
      break;
    }

    case "setCaptain": {
      const target = s.players[action.target];
      if (!target || target.team === null) return fail("Unknown player.");
      if (!isVip(s, action.playerId) && s.teams[target.team].captainId !== action.playerId) {
        return fail("Only the VIP or the current captain can pass the captaincy.");
      }
      s.teams[target.team].captainId = target.id;
      break;
    }

    case "renameTeam": {
      if (s.phase !== "lobby") return fail("Team names are locked once the game starts.");
      if (!canCaptain(s, action.playerId, action.team)) return fail("Only that team's captain or the VIP can rename it.");
      const name = cleanName(action.name, 24);
      if (name) s.teams[action.team].name = name;
      break;
    }

    case "settings": {
      if (s.phase !== "lobby") return fail("Settings are locked once the game starts.");
      if (!isVip(s, action.playerId)) return fail("Only the VIP can change settings.");
      const n = action.settings;
      const cur = s.settings;
      const next: Settings = {
        minWords: clamp(n.minWords ?? cur.minWords, SETTING_LIMITS.minWords, cur.minWords),
        finaleWords: clamp(n.finaleWords ?? cur.finaleWords, SETTING_LIMITS.finaleWords, cur.finaleWords),
        singSeconds: clamp(n.singSeconds ?? cur.singSeconds, SETTING_LIMITS.singSeconds, cur.singSeconds),
        speedSeconds: clamp(n.speedSeconds ?? cur.speedSeconds, SETTING_LIMITS.speedSeconds, cur.speedSeconds),
        boardLength: clamp(n.boardLength ?? cur.boardLength, SETTING_LIMITS.boardLength, cur.boardLength),
        autoAcceptSeconds: clamp(n.autoAcceptSeconds ?? cur.autoAcceptSeconds, SETTING_LIMITS.autoAcceptSeconds, cur.autoAcceptSeconds),
        maxTeamDiff: clamp(n.maxTeamDiff ?? cur.maxTeamDiff, SETTING_LIMITS.maxTeamDiff, cur.maxTeamDiff),
        judge: n.judge === "vip" || n.judge === "captain" ? n.judge : cur.judge,
        logTitles: n.logTitles === "off" || n.logTitles === "optional" ? n.logTitles : cur.logTitles,
        announcerAudio: typeof n.announcerAudio === "boolean" ? n.announcerAudio : cur.announcerAudio,
        showdowns: n.showdowns && n.showdowns in SHOWDOWN_RATES ? n.showdowns : cur.showdowns ?? "few",
        packs: Array.isArray(n.packs)
          ? [...new Set(n.packs.filter((p) => typeof p === "string" && allCards(s).some((c) => c.pack === p)))]
          : cur.packs,
      };
      if (next.packs.length === 0) next.packs = ["general"];
      s.settings = next;
      break;
    }

    case "importCards": {
      if (s.phase !== "lobby") return fail("Add cards before the game starts.");
      if (!isVip(s, action.playerId)) return fail("Only the VIP can add cards.");
      const cards: Card[] = [];
      for (const raw of (action.cards ?? []).slice(0, 300)) {
        const words = (raw.words ?? []).map((w) => cleanName(w, 30)).filter(Boolean);
        const category = cleanName(raw.category, 60);
        if (words.length < WORD_COLORS.length || !category) continue;
        cards.push({ id: `custom-${s.customCards.length + cards.length}`, pack: "custom", words: words.slice(0, WORD_COLORS.length), category });
      }
      if (cards.length === 0) return fail("No usable cards found. Each row needs 4 words and a category.");
      s.customCards = [...s.customCards, ...cards].slice(0, 300);
      if (!s.settings.packs.includes("custom")) s.settings.packs = [...s.settings.packs, "custom"];
      break;
    }

    case "start": {
      if (s.phase !== "lobby") return fail("The game has already started.");
      if (!isVip(s, action.playerId)) return fail("Only the VIP can start the game.");
      const a = teamPlayers(s, 0).length;
      const b = teamPlayers(s, 1).length;
      if (a < 1 || b < 1) return fail("Each team needs at least one player.");
      if (Math.abs(a - b) > s.settings.maxTeamDiff) return fail(`Teams can differ by at most ${s.settings.maxTeamDiff} player${s.settings.maxTeamDiff > 1 ? "s" : ""}.`);
      ensureCaptains(s);
      s.board = buildBoard(s);
      s.deck = buildDeck(s);
      s.teams[0].position = 0;
      s.teams[1].position = 0;
      s.initiative = [null, null];
      s.phase = "initiative";
      say(s, "initiative");
      break;
    }

    case "roll": {
      if (!me || me.team === null) return fail("Only players on a team can roll.");
      if (s.phase === "initiative") {
        const t = me.team;
        if (!canCaptain(s, action.playerId, t)) return fail("Only your captain can roll.");
        if (s.initiative[t] !== null) return fail("Your team already rolled.");
        s.initiative[t] = 1 + randInt(s, 6);
        const [x, y] = s.initiative;
        if (x !== null && y !== null) {
          if (x === y) {
            s.initiative = [null, null];
            say(s, "initiativeTie");
          } else {
            s.control = x > y ? 0 : 1;
            s.phase = "initiativeResult";
            s.phaseEndsAt = now + INITIATIVE_RESULT_MS;
            say(s, "firstTeam", { team: teamName(s, s.control) });
          }
        }
        break;
      }
      if (s.phase !== "turn") return fail("It's not time to roll.");
      const t = s.control!;
      if (me.team !== t || !canCaptain(s, action.playerId, t)) {
        return fail("Only the captain of the team with the die can roll.");
      }
      const value = 1 + randInt(s, 6);
      const from = s.teams[t].position;
      const to = Math.min(from + value, finaleIndex(s));
      s.teams[t].position = to;
      s.lastRoll = { team: t, value, from, to };
      s.phase = "moving";
      s.phaseEndsAt = now + MOVE_BASE_MS + MOVE_STEP_MS * (to - from);
      break;
    }

    case "pickSinger": {
      if (s.phase !== "pickSingers" || !s.round) return fail("No singer to pick right now.");
      const singer = s.players[action.singerId];
      if (!singer || singer.team === null) return fail("Unknown singer.");
      const t = singer.team;
      if (!s.round.needsPick.includes(t)) return fail("That team doesn't need to pick a singer.");
      if (me?.team !== t) return fail("Pick a singer from your own team.");
      if (!canCaptain(s, action.playerId, t)) return fail("Only the captain picks the singer.");
      s.round.singers[t] = singer.id;
      s.round.needsPick = s.round.needsPick.filter((x) => x !== t);
      if (s.round.needsPick.length === 0) reveal(s, now);
      break;
    }

    case "singing": {
      const r = s.round;
      if (!r || (s.phase !== "sing")) return fail("Not time to sing.");
      if (!me || me.team !== r.turn) return fail("It's not your team's turn.");
      const singer = r.singers[r.turn];
      if (singer && singer !== me.id) return fail("Only the chosen singer can sing this one.");
      r.frozenMs = Math.max(0, (r.deadline ?? now) - now);
      r.deadline = null;
      r.pendingPlayerId = me.id;
      r.judgeDeadline = s.settings.autoAcceptSeconds > 0 ? now + s.settings.autoAcceptSeconds * 1000 : null;
      s.phase = "judge";
      break;
    }

    case "judge": {
      const r = s.round;
      if (!r || s.phase !== "judge") return fail("Nothing to judge.");
      if (!canJudge(s, action.playerId, r.turn)) return fail("Only the other team's captain (or the VIP) can judge.");
      if (action.accept) {
        acceptSong(s, now);
      } else {
        say(s, "rejected", { team: teamName(s, r.turn) });
        const left = r.frozenMs ?? 0;
        startSinging(s, r.turn, left, now);
        // The clock resumes where it froze; keep the turn's original start for stats.
      }
      break;
    }

    case "title": {
      const r = s.round;
      if (!r || !me || me.team === null || s.settings.logTitles === "off") return fail("Can't log a title now.");
      const song = [...r.songs].reverse().find((x) => x.team === me.team && x.title === null);
      if (!song) return fail("No song to name.");
      song.title = cleanName(action.title, 60) || null;
      break;
    }

    case "finalePick": {
      const r = s.round;
      if (s.phase !== "finalePick" || !r?.finale || !r.card) return fail("No finale word to pick.");
      const picker = other(r.finale.team);
      if (me?.team !== picker || !canCaptain(s, action.playerId, picker)) {
        return fail("The other team's captain picks the finale word.");
      }
      const i = Math.floor(action.index);
      if (!(i >= 0 && i < r.card.words.length)) return fail("Pick one of the words on the card.");
      r.finale.pickedIndex = i;
      r.prompt = { text: r.card.words[i], isCategory: false, color: i };
      reveal(s, now);
      break;
    }

    case "speedCheck": {
      const r = s.round;
      if (!r?.finale || (s.phase !== "speed" && s.phase !== "speedConfirm")) return fail("No speed round running.");
      const item = r.finale.items[action.index];
      if (!item) return fail("Unknown item.");
      const ft = r.finale.team;
      if (action.checked) {
        if (s.phase !== "speed" || me?.team !== ft) return fail("Only the finale team checks off songs.");
        item.checked = true;
        if (r.finale.items.every((x) => x.checked)) {
          r.frozenMs = Math.max(0, (r.deadline ?? now) - now);
          r.deadline = null;
          const wait = Math.max(SPEED_CONFIRM_MIN_S, s.settings.autoAcceptSeconds);
          r.judgeDeadline = s.settings.autoAcceptSeconds > 0 ? now + wait * 1000 : null;
          s.phase = "speedConfirm";
          say(s, "speedConfirm", { other: teamName(s, other(ft)) });
        }
      } else {
        // Unchecking: the finale team fixing a slip, or the judge striking a song.
        const isJudge = canJudge(s, action.playerId, ft);
        if (me?.team !== ft && !isJudge) return fail("Only the finale team or the judge can uncheck.");
        item.checked = false;
        if (s.phase === "speedConfirm") {
          r.deadline = now + (r.frozenMs ?? 0);
          r.frozenMs = null;
          r.judgeDeadline = null;
          s.phase = "speed";
          say(s, "rejected", { team: teamName(s, ft) });
        }
      }
      break;
    }

    case "speedConfirm": {
      const r = s.round;
      if (s.phase !== "speedConfirm" || !r?.finale) return fail("Nothing to confirm.");
      if (!canJudge(s, action.playerId, r.finale.team)) return fail("Only the judge can confirm.");
      winGame(s, r.finale.team);
      break;
    }

    case "pause": {
      if (!isVip(s, action.playerId)) return fail("Only the VIP can pause.");
      if (s.phase === "lobby" || s.phase === "gameOver") return fail("Nothing to pause.");
      s.paused = { at: now };
      s.caption = LINES.paused[0];
      break;
    }

    case "resume": {
      if (!s.paused) return fail("The game isn't paused.");
      if (!isVip(s, action.playerId)) return fail("Only the VIP can resume.");
      const shift = now - s.paused.at;
      if (s.phaseEndsAt) s.phaseEndsAt += shift;
      if (s.round?.deadline) s.round.deadline += shift;
      if (s.round?.judgeDeadline) s.round.judgeDeadline += shift;
      s.paused = null;
      s.caption = "And we're back!";
      break;
    }

    case "skipCard": {
      if (!isVip(s, action.playerId)) return fail("Only the VIP can skip a card.");
      const r = s.round;
      if (!r || !["reveal", "sing", "judge"].includes(s.phase)) return fail("No card to skip right now.");
      if (r.kind === "finale") {
        // Back to the word pick with a fresh card.
        beginFinale(s, r.finale!.team, now);
      } else {
        r.songs = [];
        reveal(s, now);
      }
      break;
    }

    case "endGame": {
      if (!isVip(s, action.playerId)) return fail("Only the VIP can end the game.");
      resetForLobby(s);
      break;
    }

    case "playAgain": {
      if (s.phase !== "gameOver") return fail("The game isn't over yet.");
      if (!isVip(s, action.playerId)) return fail("Only the VIP can start a new game.");
      resetForLobby(s);
      break;
    }

    default:
      return fail("Unknown action.");
  }

  s.seq = prev.seq + 1;
  return { state: s };
}
