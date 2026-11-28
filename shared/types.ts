// Shared types for the game engine, the Worker and the web app.

export type TeamId = 0 | 1;

/** Word colors on the board and on each card, easiest first. */
export const WORD_COLORS = [
  { name: "Blue", hex: "#3b82f6" },
  { name: "Red", hex: "#e5484d" },
  { name: "Yellow", hex: "#f5b829" },
  { name: "Green", hex: "#2fbf71" },
] as const;

export const TEAM_PRESETS = [
  { name: "The Crooners", color: "#3fd8c4" },
  { name: "The Belters", color: "#b9a3ff" },
] as const;

export const PLAYER_COLORS = [
  "#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#38d9a9", "#4dabf7",
  "#748ffc", "#b197fc", "#f783ac", "#e599f7", "#a9e34b", "#ced4da",
];

export const HATS = [
  "none", "party", "top", "cowboy", "crown", "beanie", "chef", "propeller", "bucket", "viking",
] as const;
export type Hat = (typeof HATS)[number];

export type SpaceType = "start" | "word" | "category" | "pvp" | "tvp" | "finale";

export interface Space {
  type: SpaceType;
  /** Index into WORD_COLORS for word spaces. */
  color?: number;
}

export interface Card {
  id: string;
  pack: string;
  /** One word per WORD_COLORS entry. */
  words: string[];
  category: string;
}

export type JudgeMode = "captain" | "vip";

export interface Settings {
  /** Words a team must sing in a sing-off (1989 rules: 8). */
  minWords: number;
  /** Words per song in the finale speed round (1989 rules: 4). */
  finaleWords: number;
  singSeconds: number;
  speedSeconds: number;
  /** Spaces between START and the Grand Finale. */
  boardLength: number;
  judge: JudgeMode;
  /** Seconds before an un-judged song is accepted automatically. 0 = off. */
  autoAcceptSeconds: number;
  logTitles: "off" | "optional";
  maxTeamDiff: number;
  packs: string[];
  announcerAudio: boolean;
  /** How many 1 v 1 and ALL v 1 spaces the board has. */
  showdowns: Showdowns;
}

export type Showdowns = "none" | "few" | "lots";
/** Share of the board for each of 1 v 1 and ALL v 1 (36 spaces: none 0, few 2, lots 4 each). */
export const SHOWDOWN_RATES: Record<Showdowns, number> = { none: 0, few: 0.05, lots: 0.1 };

export const DEFAULT_SETTINGS: Settings = {
  minWords: 8,
  finaleWords: 4,
  singSeconds: 30,
  speedSeconds: 30,
  boardLength: 36,
  judge: "captain",
  // Off: the judge phase waits as long as the captain likes, so songs can breathe.
  autoAcceptSeconds: 0,
  logTitles: "optional",
  maxTeamDiff: 1,
  packs: ["general"],
  announcerAudio: false,
  showdowns: "few",
};

export const SETTING_LIMITS = {
  minWords: [4, 12],
  finaleWords: [2, 8],
  singSeconds: [15, 60],
  speedSeconds: [20, 90],
  boardLength: [20, 50],
  autoAcceptSeconds: [0, 15],
  maxTeamDiff: [1, 3],
} as const;

export interface Player {
  id: string;
  name: string;
  /** null for audience members. */
  team: TeamId | null;
  color: string;
  hat: Hat;
  connected: boolean;
  joinedAt: number;
}

export interface Team {
  name: string;
  color: string;
  captainId: string | null;
  /** Index into the board; 0 = START, board.length - 1 = Grand Finale. */
  position: number;
}

export type Phase =
  | "lobby"
  | "initiative"
  | "initiativeResult"
  | "turn"
  | "moving"
  | "pickSingers"
  | "reveal"
  | "sing"
  | "judge"
  | "roundOver"
  | "finalePick"
  | "speed"
  | "speedConfirm"
  | "gameOver";

export type RoundKind = "word" | "category" | "pvp" | "tvp" | "finale";

export interface Song {
  team: TeamId;
  playerId: string | null;
  title: string | null;
  /** Ms left on the clock when the song was started. */
  remainingMs: number;
}

export interface SpeedItem {
  label: string;
  isCategory: boolean;
  checked: boolean;
}

export interface Round {
  kind: RoundKind;
  /** Team that landed on the space (or the finale team). */
  startedBy: TeamId;
  /** Present only in the server's copy; stripped from views (see viewFor). */
  card: Card | null;
  prompt: { text: string; isCategory: boolean; color: number | null } | null;
  /** Restricted singer per team; null = whole team may sing. */
  singers: [string | null, string | null];
  needsPick: TeamId[];
  /** Team singing (or about to sing) right now. */
  turn: TeamId;
  turnStartedAt: number;
  deadline: number | null;
  frozenMs: number | null;
  judgeDeadline: number | null;
  pendingPlayerId: string | null;
  songs: Song[];
  finale: null | {
    team: TeamId;
    pickedIndex: number | null;
    items: SpeedItem[];
  };
  result: null | {
    winner: TeamId;
    reason: "stumped" | "finaleFailed" | "speedFailed";
  };
}

export interface PlayerStats {
  songs: number;
  fastestMs: number | null;
  clutch: number;
}

export interface Award {
  title: string;
  blurb: string;
  playerId: string | null;
  team: TeamId | null;
}

export interface GameState {
  v: 1;
  code: string;
  seq: number;
  rng: number;
  phase: Phase;
  phaseEndsAt: number | null;
  paused: { at: number } | null;
  vipId: string | null;
  players: Record<string, Player>;
  teams: [Team, Team];
  settings: Settings;
  board: Space[];
  deck: string[];
  customCards: Card[];
  cardsUsed: number;
  control: TeamId | null;
  initiative: [number | null, number | null];
  lastRoll: { team: TeamId; value: number; from: number; to: number } | null;
  round: Round | null;
  winner: TeamId | null;
  caption: string;
  stats: {
    players: Record<string, PlayerStats>;
    teams: [{ roundsWon: number; songs: number }, { roundsWon: number; songs: number }];
  };
  awards: Award[] | null;
}

/** What a screen receives: the state minus the deck and hidden cards. */
export type GameView = Omit<GameState, "deck" | "rng" | "customCards"> & {
  /** Only for the team picking the finale word. */
  finaleOptions: string[] | null;
  customCardCount: number;
};

export type Action =
  | { type: "join"; playerId: string; name: string; color: string; hat: Hat; team?: TeamId }
  | { type: "connect"; playerId: string }
  | { type: "disconnect"; playerId: string }
  | { type: "setLook"; playerId: string; color: string; hat: Hat }
  | { type: "setTeam"; playerId: string; team: TeamId; target?: string }
  | { type: "setCaptain"; playerId: string; target: string }
  | { type: "renameTeam"; playerId: string; team: TeamId; name: string }
  | { type: "settings"; playerId: string; settings: Partial<Settings> }
  | { type: "importCards"; playerId: string; cards: { words: string[]; category: string }[] }
  | { type: "start"; playerId: string }
  | { type: "roll"; playerId: string }
  | { type: "pickSinger"; playerId: string; singerId: string }
  | { type: "singing"; playerId: string }
  | { type: "judge"; playerId: string; accept: boolean }
  | { type: "title"; playerId: string; title: string }
  | { type: "finalePick"; playerId: string; index: number }
  | { type: "speedCheck"; playerId: string; index: number; checked: boolean }
  | { type: "speedConfirm"; playerId: string }
  | { type: "pause"; playerId: string }
  | { type: "resume"; playerId: string }
  | { type: "skipCard"; playerId: string }
  | { type: "endGame"; playerId: string }
  | { type: "playAgain"; playerId: string }
  | { type: "tick" };
