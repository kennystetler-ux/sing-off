// Fills a room with bot players so one person can play-test the game.
// Usage: npm run bots -- [botCount] [baseUrl]   (defaults: 5 bots, http://127.0.0.1:8787)
//
// It creates a room and prints the TV and phone links. The bots wait until a
// human joins (so the human is the VIP and controls settings and Start), then
// join and play at a human pace: captains roll, pick singers, judge and pick
// finale words; bots "sing" when it's their job. On a team with a human, bots
// leave the singing to the human unless a bot was picked as the singer.
const COUNT = Number(process.argv[2] ?? 5);
const BASE = process.argv[3] ?? "http://127.0.0.1:8787";
const WS_BASE = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

const NAMES = ["Robo Rita", "Bot Benny", "Auto Annie", "Circuit Cal", "Pixel Pam", "Droid Dave", "Chip Charlie", "Gizmo Gail", "Sprocket Sam", "Byte Bonnie"];
const COLORS = ["#ffa94d", "#38d9a9", "#748ffc", "#f783ac", "#a9e34b", "#e599f7", "#4dabf7", "#ffd43b", "#69db7c", "#b197fc"];
const HATS = ["party", "top", "cowboy", "crown", "beanie", "chef", "propeller", "bucket", "viking"];

/** A connection that quietly reconnects (same seat) when the dev server restarts. */
function connect(code, params) {
  const c = { ws: null, state: null, you: null, onState: null, closed: false };
  const open = () => {
    const ws = new WebSocket(`${WS_BASE}/ws/${code}?${new URLSearchParams(params)}`);
    c.ws = ws;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.t === "state") {
        c.state = msg.state;
        c.you = msg.you;
        c.onState?.(msg.state);
      } else if (msg.t === "error") log(`(a bot was refused: ${msg.message})`);
      else if (msg.t === "closed") c.closed = true;
    };
    ws.onerror = () => {};
    ws.onclose = () => { if (!c.closed) setTimeout(open, 1500); };
    return new Promise((res) => ws.addEventListener("open", res, { once: true }));
  };
  c.open = open();
  c.send = (m) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m));
  c.act = (action) => c.send({ t: "act", action });
  c.close = () => { c.closed = true; c.ws.close(); };
  return c;
}

const res = await fetch(`${BASE}/api/rooms`, { method: "POST" }).catch(() => null);
if (!res?.ok) {
  console.error(`Couldn't reach the game server at ${BASE}. Start it first with: npm run dev`);
  process.exit(1);
}
const { code } = await res.json();
console.log(`
  Room ${code} is ready.

  TV screen:  ${BASE}/host?room=${code}
  Your phone: ${BASE}/?code=${code}

  Join from the phone link first (you'll be the VIP). ${COUNT} bots join right after you.
  Leave this running while you play; Ctrl-C removes the bots.
`);

// Watch the room as a TV so we know when a human shows up.
const watcher = connect(code, { role: "host" });
await watcher.open;
await new Promise((resolve) => {
  watcher.onState = (s) => { if (Object.keys(s.players).length > 0) resolve(); };
});
log("A player joined. Sending in the bots...");

const bots = [];
for (let i = 0; i < COUNT; i++) {
  const seat = { pid: `bot${i}-${Math.random().toString(36).slice(2, 10)}`, token: `tok${i}-${Math.random().toString(36).slice(2, 14)}` };
  const b = connect(code, { role: "player", ...seat });
  b.pid = seat.pid;
  b.name = NAMES[i % NAMES.length];
  await b.open;
  b.send({ t: "join", name: b.name, color: COLORS[i % COLORS.length], hat: pick(HATS) });
  bots.push(b);
  await sleep(400);
}
const botIds = new Set(bots.map((b) => b.pid));
const isBot = (id) => !!id && botIds.has(id);
const bot = (id) => bots.find((b) => b.pid === id);
const other = (t) => (t === 0 ? 1 : 0);
const teamHasHuman = (s, t) => Object.values(s.players).some((p) => p.team === t && !isBot(p.id) && p.connected);
const botsOn = (s, t) => bots.filter((b) => s.players[b.pid]?.team === t);
/** The bot that should act for team t as captain, or null if a human does it. */
function captainBot(s, t) {
  const cap = s.teams[t].captainId;
  if (cap && s.players[cap]?.connected) return isBot(cap) ? bot(cap) : null;
  // Captain offline: any teammate may act; let a bot do it only if no human is on the team.
  return teamHasHuman(s, t) ? null : botsOn(s, t)[0] ?? null;
}
/** The bot that judges team t's songs, or null if a human does it. */
function judgeBot(s, t) {
  if (s.settings.judge === "vip" && s.vipId && !isBot(s.vipId) && s.players[s.vipId]?.team !== t) return null;
  return captainBot(s, other(t));
}

// One scheduled move at a time, keyed by the moment it was planned for, so a
// state change cancels a move that no longer makes sense.
let planned = null;
function plan(key, delayMs, fn) {
  if (planned?.key === key) return;
  if (planned) clearTimeout(planned.timer);
  planned = { key, timer: setTimeout(() => { planned = null; fn(); }, delayMs) };
}
function unplan() {
  if (planned) clearTimeout(planned.timer);
  planned = null;
}

// Per sing turn, decide once whether the bots sing and when.
const decided = new Map();

function think(s) {
  if (s.paused) return unplan();
  const r = s.round;
  switch (s.phase) {
    case "initiative": {
      for (const t of [0, 1]) {
        const b = s.initiative[t] === null && captainBot(s, t);
        if (b) return plan(`init${t}:${s.seq}`, rand(1200, 2500), () => b.act({ type: "roll" }));
      }
      return unplan();
    }
    case "turn": {
      const b = captainBot(s, s.control);
      if (b) return plan(`roll:${s.seq}`, rand(1500, 3000), () => { log(`${b.name} rolls for ${s.teams[s.control].name}`); b.act({ type: "roll" }); });
      return unplan();
    }
    case "pickSingers": {
      for (const t of r.needsPick) {
        const b = captainBot(s, t);
        if (!b) continue;
        const members = Object.values(s.players).filter((p) => p.team === t);
        const choice = pick(members);
        return plan(`pick${t}:${s.seq}`, rand(1500, 3000), () => { log(`${b.name} picks ${choice.name} to sing`); b.act({ type: "pickSinger", singerId: choice.id }); });
      }
      return unplan();
    }
    case "sing": {
      const t = r.turn;
      const chosen = r.singers[t];
      let singer = null;
      if (chosen) singer = isBot(chosen) ? bot(chosen) : null;
      else if (!teamHasHuman(s, t)) singer = pick(botsOn(s, t));
      if (!singer || !r.deadline) return unplan();
      const key = `sing:${r.turnStartedAt}:${r.songs.length}:${r.deadline}`;
      if (!decided.has(key)) {
        // The more songs this team has already sung this round, the likelier it's stumped.
        const sung = r.songs.filter((x) => x.team === t).length;
        const willSing = Math.random() < Math.max(0.15, 0.85 - 0.2 * sung);
        const left = r.deadline - Date.now();
        decided.set(key, willSing && left > 3000 ? rand(2500, Math.min(14000, left - 1500)) : null);
      }
      const delay = decided.get(key);
      if (delay == null) return unplan();
      return plan(key, delay, () => { log(`${singer.name} starts singing for ${s.teams[t].name}`); singer.act({ type: "singing" }); });
    }
    case "judge": {
      const j = judgeBot(s, r.turn);
      if (!j) return unplan();
      const accept = Math.random() < 0.85;
      return plan(`judge:${s.seq}`, rand(2500, 5000), () => { log(`${j.name} judges: ${accept ? "Accept" : "Nope"}`); j.act({ type: "judge", accept }); });
    }
    case "finalePick": {
      const b = captainBot(s, other(r.finale.team));
      if (!b) return unplan();
      // Only the picking team sees the options; the bot's own view has them.
      return plan(`finale:${s.seq}`, rand(2000, 4000), () => {
        const n = b.state?.finaleOptions?.length ?? 4;
        b.act({ type: "finalePick", index: Math.floor(Math.random() * n) });
      });
    }
    case "speed": {
      const ft = r.finale.team;
      if (teamHasHuman(s, ft)) return unplan();
      const next = r.finale.items.findIndex((x) => !x.checked);
      const b = botsOn(s, ft)[0];
      if (next < 0 || !b) return unplan();
      return plan(`speed:${s.seq}`, rand(2500, 6500), () => b.act({ type: "speedCheck", index: next, checked: true }));
    }
    case "speedConfirm": {
      const j = judgeBot(s, r.finale.team);
      if (!j) return unplan();
      return plan(`confirm:${s.seq}`, rand(2500, 4000), () => j.act({ type: "speedConfirm" }));
    }
    default:
      return unplan();
  }
}

watcher.onState = think;
if (watcher.state) think(watcher.state);
log(`${COUNT} bots are in. Start the game from your phone when you're ready.`);

process.on("SIGINT", () => {
  for (const b of bots) b.close();
  watcher.close();
  process.exit(0);
});
