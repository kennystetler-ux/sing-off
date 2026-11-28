import { describe, expect, it } from "vitest";
import { createGame, finaleIndex, reduce, viewFor, nextDeadline } from "../shared/engine";
import { CARDS, PACKS } from "../shared/deck";
import type { Action, GameState, Space, TeamId } from "../shared/types";

let clock = 1_000_000;
function act(s: GameState, a: Action, advance = 0): GameState {
  clock += advance;
  const r = reduce(s, a, clock);
  if (r.error) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}
function tryAct(s: GameState, a: Action) {
  return reduce(s, a, clock);
}
/** Jump the clock to just past the next deadline and tick. */
function advance(s: GameState): GameState {
  const d = nextDeadline(s);
  if (d === null) throw new Error(`no deadline in phase ${s.phase}`);
  clock = d + 1;
  return act(s, { type: "tick" });
}

const join = (s: GameState, id: string, team?: TeamId) =>
  act(s, { type: "join", playerId: id, name: id, color: "#ff6b6b", hat: "party", team });

/** Lobby with A1, A2 on team 0 and B1, B2 on team 1; A1 is VIP. */
function lobby(): GameState {
  let s = createGame("TEST", 42);
  s = join(s, "A1", 0);
  s = join(s, "B1", 1);
  s = join(s, "A2", 0);
  s = join(s, "B2", 1);
  return s;
}

/** Started game with team `first` holding the die and a custom board. */
function started(spaces: Space[], first: TeamId = 0): GameState {
  let s = act(lobby(), { type: "start", playerId: "A1" });
  s.board = [{ type: "start" }, ...spaces, { type: "finale" }];
  s.control = first;
  s.phase = "initiativeResult";
  s.phaseEndsAt = clock;
  return advance(s); // -> turn
}

const captain = (t: TeamId) => (t === 0 ? "A1" : "B1");

/** Roll and keep re-rolling from a fresh copy until the die shows `value`. */
function rollExactly(s: GameState, value: number): GameState {
  for (let seed = 1; seed < 500; seed++) {
    const c = structuredClone(s);
    c.rng = seed;
    const next = act(c, { type: "roll", playerId: captain(s.control!) });
    if (next.lastRoll!.value === value) return next;
  }
  throw new Error("could not roll value");
}

describe("deck", () => {
  it("has at least 200 original cards, four words and a category each", () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(200);
    for (const c of CARDS) {
      expect(c.words).toHaveLength(4);
      expect(c.category.length).toBeGreaterThan(0);
    }
  });
  it("never repeats a word inside a pack", () => {
    for (const p of PACKS) {
      const words = CARDS.filter((c) => c.pack === p.id).flatMap((c) => c.words.map((w) => w.toLowerCase()));
      expect(new Set(words).size, p.id).toBe(words.length);
    }
  });
});

describe("lobby", () => {
  it("makes the first player VIP and the first on each team captain", () => {
    const s = lobby();
    expect(s.vipId).toBe("A1");
    expect(s.teams[0].captainId).toBe("A1");
    expect(s.teams[1].captainId).toBe("B1");
  });
  it("auto-balances players who don't pick a team", () => {
    let s = createGame("T", 1);
    for (const id of ["p1", "p2", "p3", "p4"]) s = join(s, id);
    expect(Object.values(s.players).filter((p) => p.team === 0)).toHaveLength(2);
  });
  it("refuses to start with lopsided teams or from a non-VIP", () => {
    let s = lobby();
    expect(tryAct(s, { type: "start", playerId: "B1" }).error).toMatch(/VIP/);
    s = act(s, { type: "setTeam", playerId: "B2", team: 0 });
    expect(tryAct(s, { type: "start", playerId: "A1" }).error).toMatch(/differ/);
  });
  it("lets only the VIP change settings, and clamps them", () => {
    const s = lobby();
    expect(tryAct(s, { type: "settings", playerId: "B1", settings: { minWords: 6 } }).error).toBeTruthy();
    const t = act(s, { type: "settings", playerId: "A1", settings: { minWords: 99, packs: ["hymns", "nope"] } });
    expect(t.settings.minWords).toBe(12);
    expect(t.settings.packs).toEqual(["hymns"]);
  });
  it("imports custom cards from the VIP", () => {
    const s = act(lobby(), { type: "importCards", playerId: "A1", cards: [{ words: ["a", "b", "c", "d"], category: "Songs about tests" }, { words: ["x"], category: "bad" }] });
    expect(s.customCards).toHaveLength(1);
    expect(s.settings.packs).toContain("custom");
  });
  it("builds a board with START, the finale and the right mix", () => {
    const s = act(lobby(), { type: "start", playerId: "A1" });
    expect(s.board[0].type).toBe("start");
    expect(s.board[finaleIndex(s)].type).toBe("finale");
    expect(s.board).toHaveLength(50 + 2);
    const count = (t: string) => s.board.filter((b) => b.type === t).length;
    expect(count("pvp")).toBe(3);
    expect(count("tvp")).toBe(3);
    expect(count("category")).toBe(10);
  });
  it("lets the VIP choose how many 1 v 1 and ALL v 1 spaces there are", () => {
    const count = (s: GameState, t: string) => s.board.filter((b) => b.type === t).length;
    const lots = act(act(lobby(), { type: "settings", playerId: "A1", settings: { showdowns: "lots" } }), { type: "start", playerId: "A1" });
    expect([count(lots, "pvp"), count(lots, "tvp")]).toEqual([5, 5]);
    const none = act(act(lobby(), { type: "settings", playerId: "A1", settings: { showdowns: "none" } }), { type: "start", playerId: "A1" });
    expect([count(none, "pvp"), count(none, "tvp")]).toEqual([0, 0]);
    expect(none.board).toHaveLength(50 + 2);
    const bogus = act(lobby(), { type: "settings", playerId: "A1", settings: { showdowns: "tons" as never } });
    expect(bogus.settings.showdowns).toBe("few");
  });
});

describe("initiative", () => {
  it("re-rolls ties and gives the die to the higher roll", () => {
    let s = act(lobby(), { type: "start", playerId: "A1" });
    expect(tryAct(s, { type: "roll", playerId: "A2" }).error).toMatch(/captain/);
    for (let i = 0; i < 20 && s.phase === "initiative"; i++) {
      s = act(s, { type: "roll", playerId: "A1" });
      s = act(s, { type: "roll", playerId: "B1" });
    }
    expect(s.phase).toBe("initiativeResult");
    expect(s.control).not.toBeNull();
    s = advance(s);
    expect(s.phase).toBe("turn");
  });
});

describe("word round", () => {
  const board: Space[] = Array.from({ length: 10 }, (_, i) => ({ type: "word" as const, color: i % 4 }));

  it("moves, reveals the word for the space's color, then starts the clock for the rolling team", () => {
    let s = started(board);
    s = rollExactly(s, 3);
    expect(s.phase).toBe("moving");
    expect(s.teams[0].position).toBe(3);
    s = advance(s);
    expect(s.phase).toBe("reveal");
    const color = s.board[3].color!;
    expect(s.round!.prompt!.color).toBe(color);
    expect(s.round!.prompt!.text).toBe(s.round!.card!.words[color]);
    s = advance(s);
    expect(s.phase).toBe("sing");
    expect(s.round!.turn).toBe(0);
    expect(s.round!.deadline! - clock).toBe(30_000);
  });

  it("accept flips to the other team with a fresh clock; nope resumes the same clock", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    expect(tryAct(s, { type: "singing", playerId: "B1" }).error).toMatch(/not your team/);
    s = act(s, { type: "singing", playerId: "A2" }, 10_000);
    expect(s.phase).toBe("judge");
    expect(s.round!.frozenMs).toBe(20_000);
    expect(tryAct(s, { type: "judge", playerId: "A1", accept: true }).error).toBeTruthy(); // singing team can't judge itself
    expect(tryAct(s, { type: "judge", playerId: "B2", accept: true }).error).toBeTruthy(); // not the captain
    const rejected = act(s, { type: "judge", playerId: "B1", accept: false }, 2_000);
    expect(rejected.phase).toBe("sing");
    expect(rejected.round!.turn).toBe(0);
    expect(rejected.round!.deadline! - clock).toBe(20_000);
    const accepted = act(s, { type: "judge", playerId: "B1", accept: true });
    expect(accepted.round!.turn).toBe(1);
    expect(accepted.round!.deadline! - clock).toBe(30_000);
    expect(accepted.round!.songs).toHaveLength(1);
    expect(accepted.stats.players.A2.songs).toBe(1);
  });

  it("by default waits on the judge indefinitely, with the clock frozen", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    s = act(s, { type: "singing", playerId: "A1" }, 4_000);
    expect(s.settings.autoAcceptSeconds).toBe(0);
    expect(nextDeadline(s)).toBeNull();
    s = act(s, { type: "tick" }, 10 * 60_000); // ten minutes of singing later
    expect(s.phase).toBe("judge");
    s = act(s, { type: "judge", playerId: "B1", accept: false });
    expect(s.round!.deadline! - clock).toBe(26_000); // clock resumes where it froze
  });

  it("auto-accepts when the VIP turns that on and the judge doesn't answer", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    s.settings.autoAcceptSeconds = 5;
    s = act(s, { type: "singing", playerId: "A1" });
    s = advance(s);
    expect(s.phase).toBe("sing");
    expect(s.round!.turn).toBe(1);
  });

  it("a team that runs out of time loses the round; the winner gets the die", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    s = act(s, { type: "singing", playerId: "A1" });
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    s = advance(s); // team 1 runs out of time
    expect(s.phase).toBe("roundOver");
    expect(s.round!.result).toEqual({ winner: 0, reason: "stumped" });
    expect(s.control).toBe(0);
    s = advance(s);
    expect(s.phase).toBe("turn");
  });

  it("the rolling team stumped on the first song passes the die", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    s = advance(s);
    expect(s.control).toBe(1);
  });

  it("logs a song title for the team that sang it", () => {
    let s = advance(advance(rollExactly(started(board), 2)));
    s = act(s, { type: "singing", playerId: "A1" });
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    s = act(s, { type: "title", playerId: "A2", title: "  Some Song  " });
    expect(s.round!.songs[0].title).toBe("Some Song");
  });
});

describe("special spaces", () => {
  it("player vs player: both captains pick before the card, and only the chosen singer can sing", () => {
    let s = advance(rollExactly(started([{ type: "pvp" }, { type: "word", color: 0 }, { type: "word", color: 0 }]), 1));
    expect(s.phase).toBe("pickSingers");
    expect(s.round!.card).toBeNull();
    expect(tryAct(s, { type: "pickSinger", playerId: "A1", singerId: "B2" }).error).toBeTruthy();
    s = act(s, { type: "pickSinger", playerId: "A1", singerId: "A2" });
    expect(s.phase).toBe("pickSingers");
    s = act(s, { type: "pickSinger", playerId: "B1", singerId: "B2" });
    expect(s.phase).toBe("reveal");
    expect(s.round!.card).not.toBeNull();
    s = advance(s);
    expect(tryAct(s, { type: "singing", playerId: "A1" }).error).toMatch(/chosen singer/);
    s = act(s, { type: "singing", playerId: "A2" });
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    expect(tryAct(s, { type: "singing", playerId: "B1" }).error).toMatch(/chosen singer/);
  });

  it("team vs player: only the other team picks one singer", () => {
    let s = advance(rollExactly(started([{ type: "tvp" }, { type: "word", color: 0 }]), 1));
    expect(s.round!.needsPick).toEqual([1]);
    expect(tryAct(s, { type: "pickSinger", playerId: "A1", singerId: "A2" }).error).toBeTruthy();
    s = act(s, { type: "pickSinger", playerId: "B1", singerId: "B2" });
    s = advance(s);
    s = act(s, { type: "singing", playerId: "A2" }); // whole landing team may sing
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    expect(tryAct(s, { type: "singing", playerId: "B1" }).error).toMatch(/chosen singer/);
    expect(s.phase).toBe("sing");
  });

  it("category spaces prompt with the card's category", () => {
    let s = advance(advance(rollExactly(started([{ type: "category" }, { type: "word", color: 0 }]), 1)));
    expect(s.round!.prompt!.isCategory).toBe(true);
  });
});

describe("grand finale", () => {
  const short: Space[] = [{ type: "word", color: 0 }, { type: "word", color: 1 }];

  function toFinale(): GameState {
    let s = rollExactly(started(short), 6); // overshoot
    expect(s.teams[0].position).toBe(finaleIndex(s));
    s = advance(s);
    expect(s.phase).toBe("finalePick");
    return s;
  }

  it("the other team's captain picks a word; the finale team can't see the options", () => {
    const s = toFinale();
    expect(viewFor(s, "A1").finaleOptions).toBeNull();
    expect(viewFor(s, "host").finaleOptions).toBeNull();
    expect(viewFor(s, "B2").finaleOptions).toHaveLength(4);
    expect(tryAct(s, { type: "finalePick", playerId: "A1", index: 0 }).error).toBeTruthy();
    expect(tryAct(s, { type: "finalePick", playerId: "B1", index: 4 }).error).toBeTruthy(); // no category
    const t = act(s, { type: "finalePick", playerId: "B1", index: 2 });
    expect(t.round!.prompt!.text).toBe(t.round!.card!.words[2]);
    expect(t.phase).toBe("reveal");
  });

  it("finale team stumped in the sing-off: the die passes and they stay on the finale", () => {
    let s = act(toFinale(), { type: "finalePick", playerId: "B1", index: 0 });
    s = advance(advance(s)); // reveal -> sing -> finale team times out
    expect(s.round!.result!.reason).toBe("finaleFailed");
    expect(s.control).toBe(1);
    expect(s.teams[0].position).toBe(finaleIndex(s));
    s = advance(s);
    expect(s.phase).toBe("turn");
  });

  it("outlasting the other team leads to the speed round; all checked and confirmed wins", () => {
    let s = act(toFinale(), { type: "finalePick", playerId: "B1", index: 1 });
    s = advance(s);
    s = act(s, { type: "singing", playerId: "A1" });
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    s = advance(s); // team 1 stumped
    expect(s.phase).toBe("speed");
    const items = s.round!.finale!.items;
    expect(items).toHaveLength(4); // 3 other words + category
    expect(items.map((i) => i.label)).not.toContain(s.round!.card!.words[1]);
    expect(items[3].isCategory).toBe(true);
    expect(s.round!.deadline! - clock).toBe(30_000);
    expect(tryAct(s, { type: "speedCheck", playerId: "B1", index: 0, checked: true }).error).toBeTruthy();
    for (let i = 0; i < 4; i++) s = act(s, { type: "speedCheck", playerId: "A2", index: i, checked: true }, 2_000);
    expect(s.phase).toBe("speedConfirm");
    expect(s.round!.frozenMs).toBe(22_000);
    // The judge strikes one: the clock resumes where it froze.
    const struck = act(s, { type: "speedCheck", playerId: "B1", index: 2, checked: false }, 1_000);
    expect(struck.phase).toBe("speed");
    expect(struck.round!.deadline! - clock).toBe(22_000);
    const won = act(s, { type: "speedConfirm", playerId: "B1" });
    expect(won.phase).toBe("gameOver");
    expect(won.winner).toBe(0);
    expect(won.awards![0].title).toBe("Champions");
    expect(won.awards!.some((a) => a.title === "Golden Pipes" && a.playerId === "A1")).toBe(true);
  });

  it("missing the speed-round buzzer passes the die", () => {
    let s = act(toFinale(), { type: "finalePick", playerId: "B1", index: 0 });
    s = advance(s);
    s = act(s, { type: "singing", playerId: "A1" });
    s = act(s, { type: "judge", playerId: "B1", accept: true });
    s = advance(s);
    s = act(s, { type: "speedCheck", playerId: "A1", index: 0, checked: true });
    s = advance(s);
    expect(s.round!.result!.reason).toBe("speedFailed");
    expect(s.control).toBe(1);
  });

  it("a finale team that gets the die back plays the finale again without rolling", () => {
    let s = act(toFinale(), { type: "finalePick", playerId: "B1", index: 0 });
    s = advance(advance(s)); // fail
    s.control = 0; // pretend team 0 wins the die back
    s = advance(s);
    expect(s.phase).toBe("finalePick");
    expect(s.round!.finale!.team).toBe(0);
  });

  it("both teams can sit on the finale at once", () => {
    let s = act(toFinale(), { type: "finalePick", playerId: "B1", index: 0 });
    s = advance(advance(s)); // team 0 fails; team 1 has the die
    s = advance(s);
    expect(s.phase).toBe("turn");
    s = rollExactly(s, 6);
    s = advance(s);
    expect(s.phase).toBe("finalePick");
    expect(s.round!.finale!.team).toBe(1);
    expect(s.teams[0].position).toBe(finaleIndex(s));
  });
});

describe("VIP controls and views", () => {
  const board: Space[] = Array.from({ length: 6 }, () => ({ type: "word" as const, color: 0 }));

  it("pause freezes the clock and resume shifts every deadline", () => {
    let s = advance(advance(rollExactly(started(board), 1)));
    const before = s.round!.deadline!;
    s = act(s, { type: "pause", playerId: "A1" });
    expect(nextDeadline(s)).toBeNull();
    expect(tryAct(s, { type: "singing", playerId: "A1" }).error).toMatch(/paused/);
    s = act(s, { type: "resume", playerId: "A1" }, 60_000);
    expect(s.round!.deadline).toBe(before + 60_000);
  });

  it("skip card draws a new card and restarts the reveal", () => {
    let s = advance(advance(rollExactly(started(board), 1)));
    const first = s.round!.card!.id;
    s = act(s, { type: "skipCard", playerId: "A1" });
    expect(s.phase).toBe("reveal");
    expect(s.round!.card!.id).not.toBe(first);
  });

  it("views never include the deck or the hidden card", () => {
    const s = advance(advance(rollExactly(started(board), 1)));
    const v = viewFor(s, "B1") as unknown as Record<string, unknown>;
    expect(v.deck).toBeUndefined();
    expect(v.rng).toBeUndefined();
    expect((v.round as { card: unknown }).card).toBeNull();
  });

  it("anyone connected can use VIP controls when the VIP's phone drops", () => {
    let s = advance(advance(rollExactly(started(board), 1)));
    expect(tryAct(s, { type: "pause", playerId: "B2" }).error).toBeTruthy();
    s = act(s, { type: "disconnect", playerId: "A1" });
    s = act(s, { type: "pause", playerId: "B2" });
    expect(s.paused).not.toBeNull();
  });

  it("play again returns to the lobby with the same teams", () => {
    let s = started(board);
    s.phase = "gameOver";
    s = act(s, { type: "playAgain", playerId: "A1" });
    expect(s.phase).toBe("lobby");
    expect(s.teams[0].position).toBe(0);
    expect(Object.keys(s.players)).toHaveLength(4);
  });

  it("late joiners become audience", () => {
    const s = join(started(board), "late");
    expect(s.players.late.team).toBeNull();
  });
});
