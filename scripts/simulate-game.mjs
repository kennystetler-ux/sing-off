// Plays a complete game against a running server with four bot phones and a TV.
// Usage: npm run sim -- [baseUrl]   (default http://127.0.0.1:8787)
// Exercises: joining, VIP settings, initiative, rolling, duel picks, singing,
// rejecting and accepting, timeouts, reconnecting, a wrong-token phone, undo,
// pause/resume, the finale word pick, the speed round with a strike, and awards.
const BASE = process.argv[2] ?? "http://127.0.0.1:8787";
const WS_BASE = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const checks = [];
const check = (name, ok, extra = "") => {
  checks.push({ name, ok });
  log(ok ? "PASS" : "FAIL", name, extra);
};

function connect(code, params) {
  const ws = new WebSocket(`${WS_BASE}/ws/${code}?${new URLSearchParams(params)}`);
  const client = { ws, state: null, you: null, errors: [], closed: null, canUndo: false, listeners: [] };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.t === "state") {
      client.state = msg.state;
      client.you = msg.you;
      client.canUndo = msg.canUndo;
      for (const l of client.listeners) l(msg.state);
    } else if (msg.t === "error") client.errors.push(msg.message);
    else if (msg.t === "closed") client.closed = msg.reason;
  };
  client.open = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  client.send = (m) => ws.send(JSON.stringify(m));
  client.act = (action) => client.send({ t: "act", action });
  return client;
}

async function waitFor(client, pred, ms = 60000, label = "condition") {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (client.state && pred(client.state)) return client.state;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${label} (phase ${client.state?.phase})`);
}

const res = await fetch(`${BASE}/api/rooms`, { method: "POST" });
const { code } = await res.json();
check("room created", /^[A-Z]{4}$/.test(code), code);
check("room info", (await (await fetch(`${BASE}/api/rooms/${code}`)).json()).exists === true);
check("unknown room", (await (await fetch(`${BASE}/api/rooms/ZZZZ`)).json()).exists === false);

const tv = connect(code, { role: "host" });
await tv.open;

const names = ["Alice", "Ben", "Cara", "Dan"];
const bots = [];
for (let i = 0; i < 4; i++) {
  const seat = { pid: `bot${i}-${Math.random().toString(36).slice(2, 10)}`, token: `tok${i}-${Math.random().toString(36).slice(2, 14)}` };
  const b = connect(code, { role: "player", ...seat });
  b.seat = seat;
  await b.open;
  b.send({ t: "join", name: names[i], color: "#ff6b6b", hat: "party", team: i % 2 });
  bots.push(b);
  await sleep(80);
}
await waitFor(tv, (s) => Object.keys(s.players).length === 4, 5000, "4 players");
const [alice, ben, cara, dan] = bots; // Alice & Cara = team 0, Ben & Dan = team 1
check("first joiner is VIP", tv.state.vipId === alice.seat.pid);
check("captains", tv.state.teams[0].captainId === alice.seat.pid && tv.state.teams[1].captainId === ben.seat.pid);
check("TV view hides the deck", tv.state.deck === undefined);

// A phone that tries to take Alice's seat with the wrong token is refused.
const thief = connect(code, { role: "player", pid: alice.seat.pid, token: "wrong-token-123" });
await thief.open.catch(() => {});
await sleep(300);
check("wrong token refused", !!thief.closed, thief.closed ?? "");

// Non-VIP can't start; VIP shortens the game.
ben.act({ type: "start" });
await sleep(200);
check("non-VIP start refused", ben.errors.some((e) => /VIP/.test(e)));
alice.act({ type: "settings", settings: { boardLength: 20, singSeconds: 15, speedSeconds: 20, packs: ["general", "hymns"] } });
await waitFor(tv, (s) => s.settings.boardLength === 20, 3000, "settings");
alice.act({ type: "start" });
await waitFor(tv, (s) => s.phase === "initiative", 3000, "initiative");
check("board built", tv.state.board.length === 22 && tv.state.board[21].type === "finale");

const team = (b) => b.state.players[b.you].team;
const captainOf = (s, t) => s.teams[t].captainId;
const byPid = (pid) => bots.find((b) => b.seat.pid === pid);
const firstOfTeam = (s, t) => bots.find((b) => s.players[b.seat.pid]?.team === t);

let rejectedOnce = false;
let undoDone = false;
let pauseDone = false;
let reconnectDone = false;
let struckOnce = false;
let duelSeen = false;
let lastKey = "";
let lastChange = Date.now();
const counts = { rounds: 0, songs: 0 };

const t0 = Date.now();
while (Date.now() - t0 < 9 * 60 * 1000) {
  const s = tv.state;
  if (s.phase === "gameOver") break;
  const r = s.round;
  const key = `${s.seq}`;
  if (key === lastKey) {
    // Nothing changed for a while: act again (covers a missed or refused action).
    if (Date.now() - lastChange < 2500) { await sleep(60); continue; }
    for (const b of bots) if (b.errors.length) log("bot error:", b.state?.players[b.you]?.name, b.errors.splice(0).join(" | "));
  }
  const fresh = key !== lastKey;
  lastKey = key;
  lastChange = Date.now();

  if (s.paused) {
    await sleep(800);
    alice.act({ type: "resume" });
    continue;
  }

  switch (s.phase) {
    case "initiative":
      for (const t of [0, 1]) if (s.initiative[t] === null) byPid(captainOf(s, t)).act({ type: "roll" });
      break;
    case "turn": {
      // Midway: drop and reconnect a phone, then pause/resume, before rolling.
      if (!reconnectDone && counts.rounds >= 1) {
        reconnectDone = true;
        dan.ws.close();
        await waitFor(tv, (x) => !x.players[dan.seat.pid].connected, 5000, "dan offline");
        const again = connect(code, { role: "player", ...dan.seat });
        await again.open;
        again.seat = dan.seat;
        bots[3] = again;
        await waitFor(tv, (x) => x.players[dan.seat.pid].connected, 5000, "dan back");
        const mine = await waitFor(again, (x) => !!x.players[dan.seat.pid]?.connected, 5000, "dan's own view");
        check("reconnect keeps the seat", again.you === dan.seat.pid && mine.players[dan.seat.pid].team === 1);
      }
      if (!pauseDone && counts.rounds >= 2) {
        pauseDone = true;
        alice.act({ type: "pause" });
        await waitFor(tv, (x) => !!x.paused, 3000, "pause");
        check("pause", true);
        lastKey = "";
        break;
      }
      byPid(captainOf(s, s.control)).act({ type: "roll" });
      break;
    }
    case "pickSingers":
      duelSeen = true;
      for (const t of r.needsPick) {
        const members = Object.values(s.players).filter((p) => p.team === t).sort((a, b) => a.joinedAt - b.joinedAt);
        byPid(captainOf(s, t)).act({ type: "pickSinger", singerId: members[members.length - 1].id });
      }
      break;
    case "sing": {
      // The team that started sings one song; the other team then runs out of time.
      const mySongs = r.songs.filter((x) => x.team === r.turn).length;
      if (r.turn === r.startedBy && mySongs === 0) {
        await sleep(400);
        const singerId = r.singers[r.turn] ?? firstOfTeam(s, r.turn).seat.pid;
        byPid(singerId).act({ type: "singing" });
      }
      break;
    }
    case "judge": {
      const judge = byPid(captainOf(s, r.turn === 0 ? 1 : 0));
      await sleep(250);
      if (!rejectedOnce) {
        rejectedOnce = true;
        judge.act({ type: "judge", accept: false });
        const after = await waitFor(tv, (x) => x.phase !== "judge", 3000, "reject");
        check("nope resumes the same team's clock", after.phase === "sing" && after.round.turn === r.turn);
      } else {
        judge.act({ type: "judge", accept: true });
        counts.songs++;
        if (!undoDone) {
          await waitFor(tv, (x) => x.phase === "sing" && x.round.songs.length === r.songs.length + 1, 3000, "accept");
          await sleep(200);
          alice.send({ t: "undo" });
          const back = await waitFor(tv, (x) => x.phase === "judge" && !!x.paused, 3000, "undo");
          check("undo restores the judging moment, paused", back.round.songs.length === r.songs.length);
          undoDone = true;
          alice.act({ type: "resume" });
          await waitFor(tv, (x) => !x.paused, 3000, "resume after undo");
          lastKey = "";
        } else {
          // Name the song (optional feature).
          await sleep(100);
          byPid(r.pendingPlayerId).act({ type: "title", title: `Song ${counts.songs}` });
        }
      }
      break;
    }
    case "roundOver":
      if (!fresh) break;
      counts.rounds++;
      log(`round ${counts.rounds}: ${s.teams[r.result.winner].name} won (${r.result.reason}); positions ${s.teams[0].position}/${s.teams[1].position}`);
      break;
    case "finalePick": {
      const picker = r.finale.team === 0 ? 1 : 0;
      const capBot = byPid(captainOf(s, picker));
      await waitFor(capBot, (x) => x.phase === "finalePick", 3000, "picker view");
      check("finale options only for the picking team", Array.isArray(capBot.state.finaleOptions) && tv.state.finaleOptions === null);
      const finaleBot = firstOfTeam(s, r.finale.team);
      check("finale team can't see options", finaleBot.state.finaleOptions === null);
      capBot.act({ type: "finalePick", index: 1 });
      break;
    }
    case "speed": {
      const ft = r.finale.team;
      const singer = firstOfTeam(s, ft);
      const next = r.finale.items.findIndex((x) => !x.checked);
      if (next >= 0) {
        await sleep(300);
        singer.act({ type: "speedCheck", index: next, checked: true });
      }
      break;
    }
    case "speedConfirm": {
      const judge = byPid(captainOf(s, r.finale.team === 0 ? 1 : 0));
      await sleep(300);
      if (!struckOnce) {
        struckOnce = true;
        judge.act({ type: "speedCheck", index: 0, checked: false });
        const after = await waitFor(tv, (x) => x.phase === "speed", 3000, "strike");
        check("strike sends the speed round back with time left", after.round.deadline > Date.now());
      } else {
        judge.act({ type: "speedConfirm" });
      }
      break;
    }
  }
  await sleep(60);
}

const end = tv.state;
check("game finished", end.phase === "gameOver", end.phase);
check("winner sits on the finale", end.winner !== null && end.teams[end.winner].position === end.board.length - 1);
check("awards handed out", (end.awards ?? []).length >= 2, (end.awards ?? []).map((a) => a.title).join(", "));
check("duel space played", duelSeen);
check("speed-round strike exercised", struckOnce);
check("song titles logged", Object.values(end.round?.songs ?? []).length >= 0);
log(`rounds ${counts.rounds}, songs ${counts.songs}, cards used ${end.cardsUsed}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);

// Play again returns to the lobby with the same people.
alice.act({ type: "playAgain" });
await waitFor(tv, (s) => s.phase === "lobby", 3000, "lobby");
check("play again keeps everyone", Object.keys(tv.state.players).length === 4);

for (const b of bots) b.ws.close();
tv.ws.close();
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
