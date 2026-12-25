import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./common/style.css";
import { ask, useRoom, useTicker, useWakeLock, secondsLeft, type RoomConn } from "./common/net";
import { Safety } from "./common/Safety";
import { recall, remember } from "./common/store";
import { Avatar } from "./common/Avatar";
import { Die, teamMembers, wordColor, clockNow, verb } from "./common/ui";
import { Confetti, Graffiti, Stamp, pickCheer, useMoments } from "./common/fx";
import { canCaptain, canJudge, isVip } from "../../shared/engine";
import { PACKS } from "../../shared/deck";
import { REACTIONS, isRoomCode, type ClientAction } from "../../shared/protocol";
import { HATS, PLAYER_COLORS, SETTING_LIMITS, WORD_COLORS, type GameView, type Hat, type Settings, type TeamId } from "../../shared/types";

// ------------------------------------------------------------------ identity

interface Profile { name: string; color: string; hat: Hat }
const loadProfile = (): Profile => {
  try {
    const p = JSON.parse(recall("singoff:profile") ?? "");
    if (p?.name) return p;
  } catch { /* first visit */ }
  return { name: "", color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)], hat: "party" };
};
const saveProfile = (p: Profile) => remember("singoff:profile", JSON.stringify(p));

function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
function seatFor(code: string): { pid: string; token: string } {
  const key = `singoff:seat:${code}`;
  try {
    const s = JSON.parse(recall(key) ?? "");
    if (s?.pid && s?.token) return s;
  } catch { /* new seat */ }
  const seat = { pid: randomId(), token: randomId() };
  remember(key, JSON.stringify(seat));
  return seat;
}

// ------------------------------------------------------------------ app

function PhoneApp() {
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [code, setCode] = useState<string | null>(() => {
    const c = recall("singoff:code", "session");
    // A link to another room beats the room this tab was in.
    const link = new URLSearchParams(location.search).get("code")?.toUpperCase();
    return c && isRoomCode(c) && (!link || link === c) ? c : null;
  });
  if (!code) {
    return <JoinScreen profile={profile} onJoin={(c, p) => { saveProfile(p); setProfile(p); remember("singoff:code", c, "session"); remember("singoff:lastCode", c); setCode(c); }} />;
  }
  return <InRoom code={code} profile={profile} setProfile={(p) => { saveProfile(p); setProfile(p); }} onLeave={() => { remember("singoff:code", null, "session"); setCode(null); }} />;
}

function JoinScreen({ profile, onJoin }: { profile: Profile; onJoin: (code: string, p: Profile) => void }) {
  const fromUrl = new URLSearchParams(location.search).get("code")?.toUpperCase() ?? "";
  const [code, setCode] = useState(fromUrl || recall("singoff:lastCode") || "");
  const [p, setP] = useState(profile);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const c = code.trim().toUpperCase();
    if (!isRoomCode(c)) return setErr("Room codes are 4 letters, like on the TV.");
    if (!p.name.trim()) return setErr("Type your name.");
    setBusy(true);
    setErr(null);
    try {
      const info = await ask<{ exists: boolean }>(`/api/rooms/${c}`);
      if (!info.exists) throw new Error("No room with that code. Check the TV.");
      onJoin(c, { ...p, name: p.name.trim().slice(0, 16) });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="phone">
      <div className="center" style={{ margin: "26px 0 10px" }}>
        <div className="marquee pop" style={{ fontSize: 42 }}><h1 className="logo">REPRISE!</h1></div>
      </div>
      <div className="panel card stack">
        <label className="field">ROOM CODE
          <input className="code-input" maxLength={4} value={code} autoCapitalize="characters" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </label>
        <label className="field">YOUR NAME
          <input maxLength={16} value={p.name} placeholder="Name" onChange={(e) => setP({ ...p, name: e.target.value })} />
        </label>
        <LookPicker p={p} onChange={setP} />
        {err && <div style={{ color: "#ff8a8f", fontWeight: 700 }}>{err}</div>}
        <button className="btn huge" onClick={submit} disabled={busy}>{busy ? "Joining..." : "JOIN"}</button>
      </div>
    </div>
  );
}

function LookPicker({ p, onChange }: { p: Profile; onChange: (p: Profile) => void }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: "center" }}><Avatar color={p.color} hat={p.hat} size={96} /></div>
      <div className="swatches">
        {PLAYER_COLORS.map((c) => (
          <button key={c} aria-label={`color ${c}`} className={`swatch${p.color === c ? " on" : ""}`} style={{ background: c }} onClick={() => onChange({ ...p, color: c })} />
        ))}
      </div>
      <div className="hats">
        {HATS.map((h) => (
          <button key={h} aria-label={`${h} hat`} className={`hat-btn${p.hat === h ? " on" : ""}`} onClick={() => onChange({ ...p, hat: h })}>
            <Avatar color={p.color} hat={h} size={44} />
          </button>
        ))}
      </div>
    </div>
  );
}

function InRoom({ code, profile, setProfile, onLeave }: { code: string; profile: Profile; setProfile: (p: Profile) => void; onLeave: () => void }) {
  const seat = useMemo(() => seatFor(code), [code]);
  const params = useMemo(() => ({ role: "player", pid: seat.pid, token: seat.token }), [seat]);
  const room = useRoom(code, params);
  const sentJoin = useRef(false);
  useWakeLock(true);

  // Join (or rejoin) once connected.
  useEffect(() => {
    if (room.status === "open" && room.state && !sentJoin.current) {
      sentJoin.current = true;
      if (!room.state.players[seat.pid]) room.send({ t: "join", name: profile.name, color: profile.color, hat: profile.hat });
    }
    if (room.status !== "open") sentJoin.current = false;
  }, [room.status, room.state, room, seat.pid, profile]);

  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!room.error) return;
    setRefused(room.error);
    const t = setTimeout(room.clearError, 3500);
    return () => clearTimeout(t);
  }, [room.error, room.clearError]);

  if (room.fatal || room.status === "gone") {
    return (
      <div className="phone">
        <div className="panel card stack center">
          <h2 className="chunky">Disconnected</h2>
          <p>{room.fatal ?? "This room has closed."}</p>
          <button className="btn pink" onClick={onLeave}>Join another room</button>
        </div>
      </div>
    );
  }
  const s = room.state;
  const me = s && room.you ? s.players[room.you] : null;
  if (!s || !me) {
    // A full room, or no connection: say so, with a way back.
    const stuck = refused ?? (room.status === "closed" ? "Can't reach the game. Still trying..." : null);
    return (
      <div className="phone">
        <h2 className="chunky center pulse" style={{ marginTop: 80 }}>{stuck ?? `Joining ${code}...`}</h2>
        {stuck && <button className="btn pink" onClick={onLeave}>Go back</button>}
      </div>
    );
  }

  return (
    <>
      {room.status !== "open" && <div className="conn">Reconnecting...</div>}
      {room.error && <div className="toast" onClick={room.clearError}>{room.error}</div>}
      <Controller s={s} you={me.id} room={room} profile={profile} setProfile={setProfile} onLeave={onLeave} />
    </>
  );
}

// ------------------------------------------------------------------ controller

function Controller({ s, you, room, profile, setProfile, onLeave }: {
  s: GameView; you: string; room: RoomConn; profile: Profile; setProfile: (p: Profile) => void; onLeave: () => void;
}) {
  const act = (action: ClientAction) => room.send({ t: "act", action });
  const vip = isVip(s, you);
  const [sheet, setSheet] = useState(false);
  useBuzzOnMyMoment(s, you);
  // Your team's big moments: a song accepted or rejected, a round or the game won.
  const myTeam = s.players[you]?.team ?? null;
  const moments = useMoments(s, (m) => myTeam !== null && m.team === myTeam && m.kind !== "finale");
  useEffect(() => {
    if (moments.some((m) => m.kind === "accepted" || m.kind === "win") && "vibrate" in navigator) navigator.vibrate([60, 40, 120]);
  }, [moments]);
  const color = myTeam !== null ? s.teams[myTeam].color : "#f2c14e";

  return (
    <div className={`phone${moments.some((m) => m.kind === "rejected") ? " shake-hard" : ""}`}>
      {moments.length > 0 && (
        <div className="phone-moment">
          {moments.map((m) =>
            m.kind === "accepted" ? <Graffiti key={m.id} text={pickCheer(m.id)} color={color} size="12vw" rotate={-6} life={2400} />
              : m.kind === "rejected" ? <Stamp key={m.id} text="NOPE!" size="20vw" life={1300} />
              : <Confetti key={m.id} colors={[color, "#f2c14e", "#ffe39a", "#fff3dc"]} x={50} y={30} count={m.kind === "win" ? 110 : 70} spread={1.4} />,
          )}
        </div>
      )}
      <MeRow s={s} you={you} onVip={vip && s.phase !== "lobby" ? () => setSheet(true) : undefined} />
      {s.phase === "lobby" ? (
        <Lobby s={s} you={you} act={act} profile={profile} setProfile={setProfile} onLeave={onLeave} />
      ) : s.paused ? (
        <Screen status={{ what: "Paused", sub: vip ? "Tap VIP to resume" : "The VIP will resume the game" }} />
      ) : (
        <Play s={s} you={you} act={act} room={room} />
      )}
      <TitlePrompt s={s} you={you} act={act} />
      <div className="react-bar">
        {REACTIONS.map((e) => <button key={e} onClick={() => room.send({ t: "react", emoji: e })}>{e}</button>)}
      </div>
      {sheet && vip && s.phase !== "lobby" && <VipSheet s={s} room={room} act={act} close={() => setSheet(false)} />}
    </div>
  );
}

/** Who you are: small and steady at the top of every screen. */
function MeRow({ s, you, onVip }: { s: GameView; you: string; onVip?: () => void }) {
  const me = s.players[you];
  const team = me.team !== null ? s.teams[me.team] : null;
  return (
    <div className="me-row">
      <Avatar color={me.color} hat={me.hat} size={38} />
      <div style={{ minWidth: 0 }}>
        <div className="name">{me.name}</div>
        <div className="team" style={{ color: team?.color ?? "var(--muted)" }}>{team ? team.name : "Audience"}</div>
      </div>
      <div className="tags">
        {me.team !== null && s.teams[me.team].captainId === you && <span className="tag">CAPTAIN</span>}
        {onVip ? <button className="btn small vip-btn" onClick={onVip}>VIP ▾</button> : s.vipId === you && <span className="tag vip">VIP</span>}
      </div>
    </div>
  );
}

interface Status { what: string; sub?: string; mine?: boolean; color?: string }

/** Every game screen: whose turn (always in the same spot), then the content, then one action. */
function Screen({ status, children, actions }: { status: Status; children?: ReactNode; actions?: ReactNode }) {
  return (
    <>
      <div key={status.what} className={`status${status.mine ? " mine" : ""}`}>
        <span className="bar" style={{ background: status.color ?? (status.mine ? "var(--gold)" : "var(--muted)") }} />
        <div>
          <div className="what" style={!status.mine && status.color ? { color: status.color } : undefined}>{status.what}</div>
          {status.sub && <div className="sub">{status.sub}</div>}
        </div>
      </div>
      <div className="ph-body">{children}</div>
      {actions && <div className="ph-actions">{actions}</div>}
    </>
  );
}

function useBuzzOnMyMoment(s: GameView, you: string) {
  const me = s.players[you];
  const key = `${s.phase}:${s.round?.turn ?? ""}:${s.control ?? ""}`;
  const last = useRef(key);
  useEffect(() => {
    if (key === last.current) return;
    last.current = key;
    const mine = me.team !== null && (
      (s.phase === "turn" && s.control === me.team && s.teams[me.team].captainId === you) ||
      (s.phase === "sing" && s.round?.turn === me.team) ||
      (s.phase === "judge" && s.round && canJudge(s, you, s.round.turn)));
    if (mine && "vibrate" in navigator) navigator.vibrate(180);
  }, [key, me.team, s, you]);
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, you, act, profile, setProfile, onLeave }: {
  s: GameView; you: string; act: (a: ClientAction) => void; profile: Profile; setProfile: (p: Profile) => void; onLeave: () => void;
}) {
  const me = s.players[you];
  const vip = isVip(s, you);
  const [editLook, setEditLook] = useState(false);
  const [teamName, setTeamName] = useState("");
  const captainOf = me.team !== null && s.teams[me.team].captainId === you ? me.team : null;

  return (
    <>
      <div className="panel card stack">
        <h2 className="chunky">You're in!</h2>
        <div className="team-pick">
          {([0, 1] as TeamId[]).map((t) => (
            <button key={t} className={me.team === t ? "on" : ""} style={{ ["--c" as string]: s.teams[t].color, color: s.teams[t].color }} onClick={() => act({ type: "setTeam", team: t })}>
              {s.teams[t].name}<br /><small>{teamMembers(s, t).length} singers</small>
            </button>
          ))}
        </div>
        <div className="row wrap">
          <button className="btn small ghost" onClick={() => setEditLook(!editLook)}>{editLook ? "Done" : "Change look"}</button>
          <button className="btn small ghost" onClick={onLeave}>Leave room</button>
        </div>
        {editLook && <LookPicker p={profile} onChange={(p) => { setProfile(p); act({ type: "setLook", color: p.color, hat: p.hat }); }} />}
      </div>

      {captainOf !== null && (
        <div className="panel card stack">
          <h3 className="chunky">Captain: name your team</h3>
          <div className="row">
            <input className="grow text-input"
              maxLength={24} placeholder={s.teams[captainOf].name} value={teamName} onChange={(e) => setTeamName(e.target.value)} />
            <button className="btn small" onClick={() => { act({ type: "renameTeam", team: captainOf, name: teamName }); setTeamName(""); }}>Save</button>
          </div>
        </div>
      )}

      {vip ? <VipLobby s={s} you={you} act={act} /> : (
        <div className="panel card center">
          <p className="muted" style={{ fontWeight: 800 }}>Waiting for {s.vipId ? s.players[s.vipId]?.name : "the VIP"} to start the game...</p>
        </div>
      )}
    </>
  );
}

function Stepper({ label, value, k, act, suffix = "" }: {
  label: string; value: number; k: keyof typeof SETTING_LIMITS; act: (a: ClientAction) => void; suffix?: string;
}) {
  const [lo, hi] = SETTING_LIMITS[k];
  const step = k === "singSeconds" || k === "speedSeconds" ? 5 : k === "boardLength" ? 2 : 1;
  const set = (v: number) => act({ type: "settings", settings: { [k]: Math.min(hi, Math.max(lo, v)) } as Partial<Settings> });
  return (
    <>
      <span>{label}</span>
      <span className="stepper">
        <button onClick={() => set(value - step)} aria-label={`less ${label}`}>−</button>
        <span>{value === 0 && k === "autoAcceptSeconds" ? "Off" : `${value}${suffix}`}</span>
        <button onClick={() => set(value + step)} aria-label={`more ${label}`}>+</button>
      </span>
    </>
  );
}

function VipLobby({ s, you, act }: { s: GameView; you: string; act: (a: ClientAction) => void }) {
  const [showSettings, setShowSettings] = useState(false);
  const [csv, setCsv] = useState("");
  const st = s.settings;
  const a = teamMembers(s, 0).length;
  const b = teamMembers(s, 1).length;
  const ready = a >= 1 && b >= 1 && Math.abs(a - b) <= st.maxTeamDiff;
  const togglePack = (id: string) => {
    const packs = st.packs.includes(id) ? st.packs.filter((p) => p !== id) : [...st.packs, id];
    act({ type: "settings", settings: { packs } });
  };
  const importCsv = () => {
    const cards = csv.split(/\r?\n/).map((line) => line.split(",").map((x) => x.trim())).filter((cols) => cols.length >= 5)
      .map((cols) => ({ words: cols.slice(0, 4), category: cols.slice(4).join(", ") }));
    act({ type: "importCards", cards });
    setCsv("");
  };
  const packList = [...PACKS, ...(s.customCardCount > 0 ? [{ id: "custom", name: `Custom (${s.customCardCount})` }] : [])];

  return (
    <div className="panel card stack">
      <h2 className="chunky">You're the VIP</h2>
      <p className="muted" style={{ fontWeight: 800, margin: 0 }}>
        {a} vs {b} singers. {a + b < 4 ? "Best with 2 or more per team." : "Looking good!"}
      </p>
      <button className="btn pink huge" disabled={!ready} onClick={() => act({ type: "start" })}>EVERYBODY'S IN!</button>
      {!ready && <p className="muted" style={{ margin: 0, fontWeight: 800 }}>Each team needs a singer, and teams can differ by at most {st.maxTeamDiff}.</p>}
      <button className="btn small ghost" onClick={() => setShowSettings(!showSettings)}>{showSettings ? "Hide settings" : "Settings, card packs & players"}</button>
      {showSettings && (
        <div className="stack">
          <div className="chips">
            {packList.map((p) => (
              <button key={p.id} className={`chip${st.packs.includes(p.id) ? " on" : ""}`} onClick={() => togglePack(p.id)}>{p.name}</button>
            ))}
          </div>
          <div className="settings-grid">
            <Stepper label="Words to sing" value={st.minWords} k="minWords" act={act} />
            <Stepper label="Sing-off clock" value={st.singSeconds} k="singSeconds" act={act} suffix="s" />
            <Stepper label="Finale words per song" value={st.finaleWords} k="finaleWords" act={act} />
            <Stepper label="Speed-round clock" value={st.speedSeconds} k="speedSeconds" act={act} suffix="s" />
            <Stepper label="Board length" value={st.boardLength} k="boardLength" act={act} />
            <Stepper label="Auto-accept after" value={st.autoAcceptSeconds} k="autoAcceptSeconds" act={act} suffix="s" />
            <Stepper label="Team size difference" value={st.maxTeamDiff} k="maxTeamDiff" act={act} />
            <span>1 v 1 & ALL v 1 spaces</span>
            <span className="chips">
              {(["none", "few", "lots"] as const).map((v) => (
                <button key={v} className={`chip${(st.showdowns ?? "few") === v ? " on" : ""}`} onClick={() => act({ type: "settings", settings: { showdowns: v } })}>
                  {v === "none" ? "None" : v === "few" ? "A few" : "Lots"}
                </button>
              ))}
            </span>
            <span>Judge</span>
            <span className="chips">
              <button className={`chip${st.judge === "captain" ? " on" : ""}`} onClick={() => act({ type: "settings", settings: { judge: "captain" } })}>Captains</button>
              <button className={`chip${st.judge === "vip" ? " on" : ""}`} onClick={() => act({ type: "settings", settings: { judge: "vip" } })}>VIP</button>
            </span>
            <span>Song titles</span>
            <button className={`chip${st.logTitles === "optional" ? " on" : ""}`} onClick={() => act({ type: "settings", settings: { logTitles: st.logTitles === "off" ? "optional" : "off" } })}>
              {st.logTitles === "off" ? "Off" : "Optional"}
            </button>
            <span>Announcer voice on TV</span>
            <button className={`chip${st.announcerAudio ? " on" : ""}`} onClick={() => act({ type: "settings", settings: { announcerAudio: !st.announcerAudio } })}>
              {st.announcerAudio ? "On" : "Captions only"}
            </button>
          </div>
          <h3 className="chunky" style={{ marginTop: 8 }}>Players</h3>
          {Object.values(s.players).filter((p) => p.team !== null).map((p) => (
            <div key={p.id} className="row">
              <Avatar color={p.color} hat={p.hat} size={36} />
              <span className="grow" style={{ fontWeight: 900 }}>{p.name}{p.id === you ? " (you)" : ""}</span>
              <button className="btn small ghost" onClick={() => act({ type: "setTeam", team: p.team === 0 ? 1 : 0, target: p.id })}>Swap team</button>
              {s.teams[p.team!].captainId !== p.id && <button className="btn small ghost" onClick={() => act({ type: "setCaptain", target: p.id })}>Captain</button>}
            </div>
          ))}
          <h3 className="chunky" style={{ marginTop: 8 }}>Add your own cards</h3>
          <p className="muted" style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>One card per line: four words (easiest first), then a category. Example: <i>love, mountain, umbrella, tuba, Songs about trains</i></p>
          <label className="field">
            <textarea rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} style={{ fontSize: 15 }} />
          </label>
          <button className="btn small" disabled={!csv.trim()} onClick={importCsv}>Add cards</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ game

function Play({ s, you, act, room }: { s: GameView; you: string; act: (a: ClientAction) => void; room: RoomConn }) {
  const me = s.players[you];
  const r = s.round;
  const timed = ["sing", "judge", "speed", "speedConfirm", "reveal"].includes(s.phase);
  useTicker(timed, 200);
  const now = clockNow(s, room.now());
  const teamName = (t: TeamId) => s.teams[t].name;
  const color = (t: TeamId) => s.teams[t].color;
  const turnOf = (t: TeamId) => `${possessive(teamName(t))} turn`;
  const nameOf = (id: string | null) => (id ? s.players[id]?.name ?? "?" : "");
  const roll = <button className="btn huge" onClick={() => act({ type: "roll" })}>ROLL!</button>;

  if (me.team === null && s.phase !== "gameOver") {
    return (
      <Screen status={{ what: "You're in the audience" }}>
        <Ticket s={s} />
        <div className="calm">Send reactions to the big screen!</div>
      </Screen>
    );
  }
  const mine = me.team!;
  const theirs = other(mine);

  switch (s.phase) {
    case "initiative": {
      const rolled = s.initiative[mine];
      const can = canCaptain(s, you, mine);
      if (rolled !== null) {
        return (
          <Screen status={{ what: "Who sings first?", sub: "Waiting for the other captain" }}>
            <div><Die value={rolled} size="84px" /></div>
            <div className="calm">Your team rolled <b>{rolled}</b></div>
          </Screen>
        );
      }
      return can
        ? <Screen status={{ what: "Roll for first!", mine: true }} actions={roll} />
        : <Screen status={{ what: "Who sings first?", sub: `${nameOf(s.teams[mine].captainId)} rolls for your team` }} />;
    }
    case "initiativeResult": {
      const first = s.control!;
      return first === mine
        ? <Screen status={{ what: "You go first!", mine: true }}><div className="big-emoji pop">🎤</div></Screen>
        : <Screen status={{ what: `${teamName(first)} ${verb(teamName(first), "goes", "go")} first`, color: color(first) }} />;
    }
    case "turn": {
      const t = s.control!;
      if (t !== mine) return <Screen status={{ what: turnOf(t), sub: "They're rolling", color: color(t) }} />;
      return canCaptain(s, you, t)
        ? <Screen status={{ what: "Your turn", mine: true }} actions={roll} />
        : <Screen status={{ what: "Your turn", sub: `${nameOf(s.teams[t].captainId)} is rolling`, mine: true }} />;
    }
    case "moving": {
      const lr = s.lastRoll!;
      return (
        <Screen status={lr.team === mine ? { what: `You rolled a ${lr.value}`, mine: true } : { what: `${teamName(lr.team)} rolled a ${lr.value}`, color: color(lr.team) }}>
          <div><Die value={lr.value} size="84px" rolling /></div>
        </Screen>
      );
    }
    case "pickSingers": {
      const kind = r!.kind === "pvp" ? "1 v 1" : "ALL v 1";
      const needs = r!.needsPick.includes(mine);
      if (needs && canCaptain(s, you, mine)) {
        return (
          <Screen status={{ what: "Pick your singer", sub: r!.kind === "pvp" ? "1 v 1: only they may sing" : `ALL v 1: they face all of ${teamName(theirs)}`, mine: true }}>
            <div className="pick-list">
              {teamMembers(s, mine).map((p) => (
                <button key={p.id} onClick={() => act({ type: "pickSinger", singerId: p.id })}>
                  <Avatar color={p.color} hat={p.hat} size={44} /> {p.name}{p.id === you ? " (me)" : ""}
                </button>
              ))}
            </div>
          </Screen>
        );
      }
      if (r!.singers[mine] === you) return <Screen status={{ what: "You're singing!", sub: `${kind}: only you can sing`, mine: true }}><div className="big-emoji pop">🎤</div></Screen>;
      const sub = needs ? "Your captain is picking a singer"
        : r!.kind === "tvp" && r!.startedBy === mine ? "Your whole team sings this one"
        : "The other captain is picking";
      return <Screen status={{ what: kind, sub }} />;
    }
    case "reveal": {
      const first = r!.startedBy;
      const secs = Math.max(1, Math.ceil(((s.phaseEndsAt ?? now) - now) / 1000));
      return (
        <Screen status={first === mine ? { what: "You sing first", mine: true } : { what: `${teamName(first)} ${verb(teamName(first), "sings", "sing")} first`, color: color(first) }}>
          <Ticket s={s} />
          <div className="clock"><div className="num">{secs}</div></div>
        </Screen>
      );
    }
    case "sing": {
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      const singer = r!.singers[r!.turn];
      if (r!.turn !== mine) {
        return (
          <Screen status={{ what: turnOf(r!.turn), sub: canJudge(s, you, r!.turn) ? "You'll judge their song" : undefined, color: color(r!.turn) }}>
            <Ticket s={s} />
            <Clock secs={secs} total={s.settings.singSeconds} theirs={color(r!.turn)} />
            <div className="calm">Think of your next song.</div>
          </Screen>
        );
      }
      if (singer && singer !== you) {
        return (
          <Screen status={{ what: `${nameOf(singer)} sings`, sub: "No helping!", mine: true }}>
            <Ticket s={s} />
            <Clock secs={secs} total={s.settings.singSeconds} />
          </Screen>
        );
      }
      return (
        <Screen status={{ what: singer === you ? "You're singing" : "Your turn", mine: true }}
          actions={<button className="btn huge" onClick={() => act({ type: "singing" })}>GOT ONE!</button>}>
          <Ticket s={s} />
          <Clock secs={secs} total={s.settings.singSeconds} />
        </Screen>
      );
    }
    case "judge": {
      const sung = r!.turn;
      const hasSong = `${teamName(sung)} ${verb(teamName(sung), "has", "have")} a song`;
      if (canJudge(s, you, sung)) {
        const p = r!.prompt;
        return (
          <Screen status={{ what: "You're judging", sub: hasSong, mine: true }}
            actions={<>
              <button className="btn green" onClick={() => act({ type: "judge", accept: true })}><span style={{ fontSize: 30 }}>👍</span>ACCEPT</button>
              <button className="btn red" onClick={() => act({ type: "judge", accept: false })}><span style={{ fontSize: 30 }}>👎</span>NOPE</button>
            </>}>
            <Ticket s={s} />
            <div className="calm">
              <b>{s.settings.minWords}+ words</b>, with the tune,<br />
              {p?.isCategory ? <>and it has to <b>fit the category</b>.</> : <>and it has to say <b>“{p?.text}”</b>.</>}
              {r!.judgeDeadline && <><br />Auto-accepts in {Math.ceil(Math.max(0, r!.judgeDeadline - now) / 1000)}s</>}
            </div>
          </Screen>
        );
      }
      if (sung === mine) {
        return (
          <Screen status={{ what: "Sing it!", sub: `Clock stopped at ${Math.ceil((r!.frozenMs ?? 0) / 1000)}`, mine: true }}>
            <Ticket s={s} />
            <div className="calm">Waiting on <b>{teamName(theirs)}</b><br />to confirm your song…</div>
          </Screen>
        );
      }
      return (
        <Screen status={{ what: hasSong, sub: "Your captain is judging", color: color(sung) }}>
          <Ticket s={s} />
        </Screen>
      );
    }
    case "roundOver": {
      const w = r!.result!.winner;
      return w === mine
        ? <Screen status={{ what: "You won the round!", mine: true }}><div className="big-emoji pop">🎉</div></Screen>
        : <Screen status={{ what: `${teamName(w)} ${verb(teamName(w), "wins", "win")} the round`, color: color(w) }}><div className="big-emoji pop">😬</div></Screen>;
    }
    case "finalePick": {
      if (s.finaleOptions) {
        if (!canCaptain(s, you, mine)) return <Screen status={{ what: "Grand Finale", sub: "Your captain is picking their word" }} />;
        return (
          <Screen status={{ what: "Pick their word", sub: `${teamName(theirs)} must sing it first`, mine: true }}>
            <div className="pick-list">
              {s.finaleOptions.map((w, i) => (
                <button key={i} style={{ background: WORD_COLORS[i].hex, color: "var(--dark)", boxShadow: "none", justifyContent: "center", fontWeight: 900 }}
                  onClick={() => act({ type: "finalePick", index: i })}>{w}</button>
              ))}
            </div>
          </Screen>
        );
      }
      return <Screen status={{ what: "Grand Finale!", sub: `${teamName(theirs)} ${verb(teamName(theirs), "is", "are")} choosing your word`, mine: true }}><div className="big-emoji pop">🌟</div></Screen>;
    }
    case "speed":
    case "speedConfirm": {
      const fin = r!.finale!;
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      const finaleTeam = fin.team === mine;
      const judge = canJudge(s, you, fin.team);
      const status: Status = finaleTeam ? { what: "Speed round!", sub: "Tap each song as you sing it", mine: true }
        : judge ? { what: "You're judging", sub: "Strike any song that doesn't count", mine: true }
        : { what: "Speed round", sub: `${teamName(fin.team)} ${verb(teamName(fin.team), "is", "are")} going for the win`, color: color(fin.team) };
      return (
        <Screen status={status}
          actions={s.phase === "speedConfirm" && judge ? <button className="btn green" onClick={() => act({ type: "speedConfirm" })}>They did it! Accept</button> : undefined}>
          <Clock secs={secs} total={s.settings.speedSeconds} theirs={finaleTeam ? undefined : color(fin.team)} />
          <div className="items">
            {fin.items.map((it, i) => (
              <button key={i} className={it.checked ? "done" : ""}
                onClick={() => {
                  if (finaleTeam && s.phase === "speed") act({ type: "speedCheck", index: i, checked: !it.checked });
                  else if (judge && it.checked) act({ type: "speedCheck", index: i, checked: false });
                }}>
                <span className="box">{it.checked ? "✓" : ""}</span>
                <span className="grow">{it.isCategory ? `Category: ${it.label}` : it.label}</span>
                {judge && it.checked && <span className="strike">STRIKE</span>}
              </button>
            ))}
          </div>
          {s.phase === "speedConfirm" && !judge && <div className="calm">Waiting for the judge…</div>}
        </Screen>
      );
    }
    case "gameOver": {
      const w = s.winner;
      const won = w !== null && w === me.team;
      return (
        <Screen status={w === null ? { what: "Game over" } : won ? { what: "You win!", mine: true } : { what: `${teamName(w)} ${verb(teamName(w), "wins", "win")}!`, color: color(w) }}
          actions={isVip(s, you) ? <button className="btn huge" onClick={() => act({ type: "playAgain" })}>PLAY AGAIN</button> : undefined}>
          <div className="big-emoji pop">{won ? "🏆" : "👏"}</div>
          {(s.awards ?? []).filter((a) => a.playerId).map((a, i) => (
            <div key={i} className="calm" style={{ fontSize: 15 }}><b style={{ color: "var(--gold-hi)" }}>{a.title}:</b> {nameOf(a.playerId)}, {a.blurb}</div>
          ))}
        </Screen>
      );
    }
    default:
      return null;
  }
}

const other = (t: TeamId): TeamId => (t === 0 ? 1 : 0);
/** "The Belters" -> "The Belters'", "Team Rocket" -> "Team Rocket's". */
const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** The word or category, as an admit-one ticket in its card color. */
function Ticket({ s }: { s: GameView }) {
  const p = s.round?.prompt;
  if (!p) return null;
  return (
    <div key={p.text} className={`ticket pop${p.isCategory ? " cat" : ""}`} style={{ background: wordColor(p.color) }}>
      <span className="k">{p.isCategory ? "CATEGORY" : "THE WORD"}</span>{p.text}
    </div>
  );
}

/** Seconds left, with a bar. Gold when it's your clock; dimmed in their color when it's theirs. */
function Clock({ secs, total, theirs }: { secs: number; total: number; theirs?: string }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, secs / total)) : 0;
  const cls = `clock${theirs ? " theirs" : ""}${!theirs && secs <= 10 ? " low" : ""}`;
  return (
    <div className={cls} style={theirs ? ({ "--c": theirs } as CSSProperties) : undefined}>
      <div className="num">{Math.ceil(secs)}</div>
      <div className="track"><div className="fill" style={{ width: `${frac * 100}%` }} /></div>
    </div>
  );
}

function TitlePrompt({ s, you, act }: { s: GameView; you: string; act: (a: ClientAction) => void }) {
  const me = s.players[you];
  const [title, setTitle] = useState("");
  const r = s.round;
  if (!r || me.team === null || s.settings.logTitles === "off" || s.phase === "gameOver") return null;
  const song = [...r.songs].reverse().find((x) => x.team === me.team);
  if (!song || song.title !== null) return null;
  // Don't distract the team while it's their turn to sing, or anyone while a song is being judged.
  if (s.phase === "judge" || s.phase === "speedConfirm" || (s.phase === "sing" && r.turn === me.team)) return null;
  return (
    <div className="panel title-prompt rise">
      <input className="grow text-input" style={{ fontSize: 16 }} maxLength={60} placeholder="Name that song (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button className="btn small" disabled={!title.trim()} onClick={() => { act({ type: "title", title }); setTitle(""); }}>Save</button>
    </div>
  );
}

function VipSheet({ s, room, act, close }: { s: GameView; room: RoomConn; act: (a: ClientAction) => void; close: () => void }) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const canSkip = ["reveal", "sing", "judge"].includes(s.phase);
  return (
    <div className="sheet" onClick={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <h2 className="chunky" style={{ margin: 0 }}>VIP controls</h2>
        {s.paused ? (
          <button className="btn green" onClick={() => { act({ type: "resume" }); close(); }}>▶ Resume</button>
        ) : (
          <button className="btn" disabled={s.phase === "gameOver"} onClick={() => { act({ type: "pause" }); close(); }}>⏸ Pause</button>
        )}
        <button className="btn ghost" disabled={!room.canUndo} onClick={() => { room.send({ t: "undo" }); close(); }}>↶ Undo last action</button>
        <button className="btn ghost" disabled={!canSkip || !!s.paused} onClick={() => { act({ type: "skipCard" }); close(); }}>⏭ Skip this card</button>
        {confirmEnd ? (
          <button className="btn red" onClick={() => { act({ type: "endGame" }); close(); }}>Yes, end the game and go back to the lobby</button>
        ) : (
          <button className="btn red" onClick={() => setConfirmEnd(true)}>End game</button>
        )}
        <button className="btn small ghost" onClick={close}>Close</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Safety><PhoneApp /></Safety>);
