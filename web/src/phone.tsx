import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./common/style.css";
import { useRoom, useTicker, useWakeLock, secondsLeft, type RoomConn } from "./common/net";
import { Avatar } from "./common/Avatar";
import { Die, teamMembers, wordColor, clockNow, verb } from "./common/ui";
import { canCaptain, canJudge, isVip } from "../../shared/engine";
import { PACKS } from "../../shared/deck";
import { REACTIONS, isRoomCode, type ClientAction } from "../../shared/protocol";
import { HATS, PLAYER_COLORS, SETTING_LIMITS, WORD_COLORS, type GameView, type Hat, type Settings, type TeamId } from "../../shared/types";

// ------------------------------------------------------------------ identity

interface Profile { name: string; color: string; hat: Hat }
const loadProfile = (): Profile => {
  try {
    const p = JSON.parse(localStorage.getItem("singoff:profile") ?? "");
    if (p?.name) return p;
  } catch { /* first visit */ }
  return { name: "", color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)], hat: "party" };
};
const saveProfile = (p: Profile) => localStorage.setItem("singoff:profile", JSON.stringify(p));

function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
function seatFor(code: string): { pid: string; token: string } {
  const key = `singoff:seat:${code}`;
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? "");
    if (s?.pid && s?.token) return s;
  } catch { /* new seat */ }
  const seat = { pid: randomId(), token: randomId() };
  localStorage.setItem(key, JSON.stringify(seat));
  return seat;
}

// ------------------------------------------------------------------ app

function PhoneApp() {
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [code, setCode] = useState<string | null>(() => {
    const c = sessionStorage.getItem("singoff:code");
    return c && isRoomCode(c) ? c : null;
  });
  if (!code) {
    return <JoinScreen profile={profile} onJoin={(c, p) => { saveProfile(p); setProfile(p); sessionStorage.setItem("singoff:code", c); localStorage.setItem("singoff:lastCode", c); setCode(c); }} />;
  }
  return <InRoom code={code} profile={profile} setProfile={(p) => { saveProfile(p); setProfile(p); }} onLeave={() => { sessionStorage.removeItem("singoff:code"); setCode(null); }} />;
}

function JoinScreen({ profile, onJoin }: { profile: Profile; onJoin: (code: string, p: Profile) => void }) {
  const fromUrl = new URLSearchParams(location.search).get("code")?.toUpperCase() ?? "";
  const [code, setCode] = useState(fromUrl || localStorage.getItem("singoff:lastCode") || "");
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
      const res = await fetch(`/api/rooms/${c}`);
      const info = (await res.json()) as { exists: boolean };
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
      <h1 className="logo chunky center" style={{ fontSize: 48, margin: "12px 0" }}>Sing<span>-Off!</span></h1>
      <div className="panel card stack">
        <label className="field">ROOM CODE
          <input className="code-input" maxLength={4} value={code} autoCapitalize="characters" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </label>
        <label className="field">YOUR NAME
          <input maxLength={16} value={p.name} placeholder="Name" onChange={(e) => setP({ ...p, name: e.target.value })} />
        </label>
        <LookPicker p={p} onChange={setP} />
        {err && <div style={{ color: "var(--red)", fontWeight: 900 }}>{err}</div>}
        <button className="btn pink huge" onClick={submit} disabled={busy}>{busy ? "Joining..." : "JOIN"}</button>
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

  useEffect(() => {
    if (!room.error) return;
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
  if (!s || !me) return <div className="phone"><h2 className="chunky center pulse" style={{ marginTop: 80 }}>Joining {code}...</h2></div>;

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
  const me = s.players[you];
  const act = (action: ClientAction) => room.send({ t: "act", action });
  const vip = isVip(s, you);
  const [sheet, setSheet] = useState(false);
  useBuzzOnMyMoment(s, you);

  return (
    <div className="phone">
      <Header s={s} you={you} />
      {s.phase === "lobby" ? (
        <Lobby s={s} you={you} act={act} profile={profile} setProfile={setProfile} onLeave={onLeave} />
      ) : s.paused ? (
        <div className="panel card center"><h2 className="chunky">Paused</h2><p className="muted">{vip ? "Tap VIP to resume." : "The VIP will resume the game."}</p></div>
      ) : (
        <Play s={s} you={you} act={act} room={room} />
      )}
      <TitlePrompt s={s} you={you} act={act} />
      <div className="react-bar">
        {REACTIONS.map((e) => <button key={e} onClick={() => room.send({ t: "react", emoji: e })}>{e}</button>)}
      </div>
      {vip && s.phase !== "lobby" && (
        <>
          <button className="btn small pink vip-fab" onClick={() => setSheet(true)}>VIP</button>
          {sheet && <VipSheet s={s} room={room} act={act} close={() => setSheet(false)} />}
        </>
      )}
    </div>
  );
}

function Header({ s, you }: { s: GameView; you: string }) {
  const me = s.players[you];
  const team = me.team !== null ? s.teams[me.team] : null;
  return (
    <div className="panel phone-head" style={{ background: team ? `linear-gradient(90deg, ${team.color}66, var(--panel))` : undefined }}>
      <Avatar color={me.color} hat={me.hat} size={48} />
      <div className="grow">
        <div className="name">{me.name}</div>
        <div className="team">{team ? team.name : "Audience"}</div>
      </div>
      {me.team !== null && s.teams[me.team].captainId === you && <span className="tag">CAPTAIN</span>}
      {s.vipId === you && <span className="tag vip">VIP</span>}
    </div>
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
            <button key={t} className={me.team === t ? "on" : ""} style={{ background: s.teams[t].color }} onClick={() => act({ type: "setTeam", team: t })}>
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
            <input className="grow" style={{ border: "4px solid var(--line)", borderRadius: 14, padding: 10, fontWeight: 800, fontSize: 18 }}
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
  const myTeam = me.team;
  const timed = ["sing", "judge", "speed", "speedConfirm", "reveal"].includes(s.phase);
  useTicker(timed, 200);
  const now = clockNow(s, room.now());
  const teamName = (t: TeamId) => s.teams[t].name;
  const teamTurn = (t: TeamId) => possessive(s.teams[t].name);
  const nameOf = (id: string | null) => (id ? s.players[id]?.name ?? "?" : "");
  const Waiting = ({ text }: { text: string }) => <div className="panel card center"><p style={{ fontWeight: 900, fontSize: 20 }}>{text}</p></div>;

  if (myTeam === null && s.phase !== "gameOver") {
    return (
      <>
        {r?.prompt && <Prompt s={s} />}
        <Waiting text="You're in the audience. Send reactions to the big screen!" />
      </>
    );
  }

  switch (s.phase) {
    case "initiative": {
      const mine = s.initiative[myTeam!];
      const can = canCaptain(s, you, myTeam!);
      return (
        <div className="panel card stack center">
          <h2 className="chunky">Who sings first?</h2>
          {mine !== null ? <><Die value={mine} size="80px" /><p>Your team rolled {mine}. Waiting for the other captain...</p></> :
            can ? <button className="btn huge pulse" onClick={() => act({ type: "roll" })}>ROLL!</button> :
              <p>Your captain, {nameOf(s.teams[myTeam!].captainId)}, rolls for the team.</p>}
        </div>
      );
    }
    case "initiativeResult":
      return <Waiting text={`${teamName(s.control!)} ${verb(teamName(s.control!), "goes", "go")} first!`} />;
    case "turn": {
      const t = s.control!;
      if (t === myTeam && canCaptain(s, you, t)) {
        return (
          <div className="stack">
            <button className="btn huge pulse" onClick={() => act({ type: "roll" })}>🎲 ROLL!</button>
            <p className="center muted" style={{ fontWeight: 800 }}>Your team has the die.</p>
          </div>
        );
      }
      return <Waiting text={t === myTeam ? `Your captain ${nameOf(s.teams[t].captainId)} is rolling...` : `${teamName(t)} ${verb(teamName(t), "is", "are")} rolling...`} />;
    }
    case "moving":
      return (
        <div className="panel card stack center">
          <Die value={s.lastRoll?.value ?? 1} size="80px" rolling />
          <p style={{ fontWeight: 900, fontSize: 20 }}>{teamName(s.lastRoll!.team)} rolled a {s.lastRoll?.value}!</p>
        </div>
      );
    case "pickSingers": {
      const needs = r!.needsPick.includes(myTeam!);
      if (needs && canCaptain(s, you, myTeam!)) {
        return (
          <div className="panel card stack">
            <h2 className="chunky">{r!.kind === "pvp" ? "Player vs. Player" : "Team vs. Player"}</h2>
            <p style={{ margin: 0, fontWeight: 800 }}>Pick your singer. Only they can sing this round; no helping!</p>
            <div className="pick-list">
              {teamMembers(s, myTeam!).map((p) => (
                <button key={p.id} onClick={() => act({ type: "pickSinger", singerId: p.id })}>
                  <Avatar color={p.color} hat={p.hat} size={44} /> {p.name}{p.id === you ? " (me)" : ""}
                </button>
              ))}
            </div>
          </div>
        );
      }
      if (r!.singers[myTeam!] === you) return <Waiting text="You're the singer! Warm up..." />;
      return <Waiting text={needs ? "Your captain is picking a singer..." : r!.kind === "tvp" && r!.startedBy === myTeam ? "Your whole team sings this one. The other team is picking their singer..." : "Waiting for the other captain to pick..."} />;
    }
    case "reveal":
      return (
        <>
          <Prompt s={s} />
          <Waiting text={r!.startedBy === myTeam ? "Get ready! Your team sings first." : `${teamName(r!.startedBy)} ${verb(teamName(r!.startedBy), "sings", "sing")} first. Start thinking!`} />
        </>
      );
    case "sing": {
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      const singer = r!.singers[r!.turn];
      const myTurn = r!.turn === myTeam;
      return (
        <>
          <Prompt s={s} />
          <div className={`phone-timer${secs <= 10 ? " low" : ""}`}>{Math.ceil(secs)}</div>
          {myTurn ? (
            singer && singer !== you ? (
              <Waiting text={`Only ${nameOf(singer)} can sing this one. No helping!`} />
            ) : (
              <>
                <button className="btn pink huge pulse" onClick={() => act({ type: "singing" })}>🎤 GOT ONE!</button>
                <p className="center muted" style={{ fontWeight: 800, margin: 0 }}>Stops the clock. Then sing it for {teamName(other(r!.turn))}: at least {s.settings.minWords} words, with the tune.</p>
              </>
            )
          ) : (
            <Waiting text={canJudge(s, you, r!.turn) ? `${teamTurn(r!.turn)} turn. Listen up: you'll judge their song!` : `${teamTurn(r!.turn)} turn. Think of your next song!`} />
          )}
        </>
      );
    }
    case "judge": {
      const judge = canJudge(s, you, r!.turn);
      return (
        <>
          <Prompt s={s} />
          {judge ? (
            <div className="panel card stack center">
              <div className="row" style={{ justifyContent: "center" }}>
                <Avatar color={s.players[r!.pendingPlayerId ?? ""]?.color ?? "#fff"} hat={s.players[r!.pendingPlayerId ?? ""]?.hat ?? "none"} size={64} singing />
                <h2 className="chunky" style={{ margin: 0 }}>{teamName(r!.turn)} {verb(teamName(r!.turn), "has", "have")} a song!</h2>
              </div>
              <p style={{ margin: 0, fontWeight: 800 }}>Did they sing {s.settings.minWords}+ words, with the tune, including the {r!.prompt?.isCategory ? "category" : "word"}? Be generous: you're next!</p>
              <div className="row" style={{ alignItems: "stretch" }}>
                <button className="btn green grow" style={{ fontSize: 26, padding: "16px 8px", flexDirection: "column", flexBasis: 0 }} onClick={() => act({ type: "judge", accept: true })}><span style={{ fontSize: 34 }}>👍</span>ACCEPT</button>
                <button className="btn red grow" style={{ fontSize: 26, padding: "16px 8px", flexDirection: "column", flexBasis: 0 }} onClick={() => act({ type: "judge", accept: false })}><span style={{ fontSize: 34 }}>👎</span>NOPE</button>
              </div>
              {r!.judgeDeadline && <p className="muted" style={{ margin: 0, fontWeight: 800 }}>Auto-accepts in {Math.ceil(Math.max(0, r!.judgeDeadline - now) / 1000)}s</p>}
            </div>
          ) : (
            <Waiting text={r!.turn === myTeam ? `Sing it! Waiting on ${teamName(other(r!.turn))} to confirm your song...` : `${teamName(r!.turn)} ${verb(teamName(r!.turn), "has", "have")} a song. Your captain is judging.`} />
          )}
        </>
      );
    }
    case "roundOver": {
      const res = r!.result!;
      const won = res.winner === myTeam;
      return (
        <div className="panel card stack center">
          <div style={{ fontSize: 64 }}>{won ? "🎉" : "😬"}</div>
          <h2 className="chunky">{won ? "Your team wins the round!" : `${teamName(res.winner)} ${verb(teamName(res.winner), "wins", "win")} the round`}</h2>
        </div>
      );
    }
    case "finalePick": {
      if (s.finaleOptions) {
        if (!canCaptain(s, you, myTeam!)) return <Waiting text="Your captain is picking the finale word..." />;
        return (
          <div className="panel card stack">
            <h2 className="chunky">Grand Finale!</h2>
            <p style={{ margin: 0, fontWeight: 800 }}>Pick the word {teamName(r!.finale!.team)} must sing first. Make it hard!</p>
            <div className="pick-list">
              {s.finaleOptions.map((w, i) => (
                <button key={i} style={{ background: WORD_COLORS[i].hex, color: "var(--line)" }} onClick={() => act({ type: "finalePick", index: i })}>{w}</button>
              ))}
            </div>
          </div>
        );
      }
      return <Waiting text={r!.finale!.team === myTeam ? "You're in the Grand Finale! The other team is choosing your word..." : "The other team's captain is choosing..."} />;
    }
    case "speed":
    case "speedConfirm": {
      const fin = r!.finale!;
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      const finaleTeam = fin.team === myTeam;
      const judge = canJudge(s, you, fin.team);
      return (
        <>
          <div className={`phone-timer${secs <= 10 ? " low" : ""}`}>{Math.ceil(secs)}</div>
          <div className="panel card stack">
            <h2 className="chunky">{finaleTeam ? "Sing them all! Tap each one you've sung." : judge ? "Strike any song that doesn't count." : "Speed round!"}</h2>
            <p className="muted" style={{ margin: 0, fontWeight: 800 }}>{s.settings.finaleWords}+ words each, every song different.</p>
            <div className="items">
              {fin.items.map((it, i) => (
                <button key={i} className={it.checked ? "done" : ""}
                  onClick={() => {
                    if (finaleTeam && s.phase === "speed") act({ type: "speedCheck", index: i, checked: !it.checked });
                    else if (judge && it.checked) act({ type: "speedCheck", index: i, checked: false });
                  }}>
                  <span className="box">{it.checked ? "✓" : ""}</span>
                  <span className="grow">{it.isCategory ? `Category: ${it.label}` : it.label}</span>
                  {judge && it.checked && <span className="tag" style={{ background: "var(--red)", color: "#fff" }}>STRIKE</span>}
                </button>
              ))}
            </div>
            {s.phase === "speedConfirm" && judge && (
              <button className="btn green huge" onClick={() => act({ type: "speedConfirm" })}>They did it! Accept</button>
            )}
            {s.phase === "speedConfirm" && !judge && <p className="center" style={{ fontWeight: 900 }}>Waiting for the judge...</p>}
          </div>
        </>
      );
    }
    case "gameOver": {
      const won = s.winner !== null && s.winner === myTeam;
      return (
        <div className="panel card stack center">
          <div style={{ fontSize: 64 }}>{won ? "🏆" : "👏"}</div>
          <h2 className="chunky">{s.winner !== null ? (won ? "You win!" : `${teamName(s.winner)} ${verb(teamName(s.winner), "wins", "win")}!`) : "Game over"}</h2>
          {(s.awards ?? []).filter((a) => a.playerId).map((a, i) => (
            <p key={i} style={{ margin: 0, fontWeight: 800 }}><b style={{ color: "var(--yellow)" }}>{a.title}:</b> {nameOf(a.playerId)}, {a.blurb}</p>
          ))}
          {isVip(s, you) && <button className="btn pink huge" onClick={() => act({ type: "playAgain" })}>PLAY AGAIN</button>}
        </div>
      );
    }
    default:
      return null;
  }
}

const other = (t: TeamId): TeamId => (t === 0 ? 1 : 0);
/** "The Belters" -> "The Belters'", "Team Rocket" -> "Team Rocket's". */
const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

function Prompt({ s }: { s: GameView }) {
  const p = s.round?.prompt;
  if (!p) return null;
  return (
    <div className="prompt-box pop" style={{ background: wordColor(p.color) }}>
      <div className="k">{p.isCategory ? "Category" : "The word is"}</div>
      <div className="w">{p.text}</div>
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
  // Don't distract the team while it's their turn to sing.
  if ((s.phase === "sing" || s.phase === "judge") && r.turn === me.team) return null;
  return (
    <div className="panel card stack" style={{ padding: 12 }}>
      <div className="row">
        <input className="grow" maxLength={60} placeholder="Name that song (optional)" value={title} onChange={(e) => setTitle(e.target.value)}
          style={{ border: "4px solid var(--line)", borderRadius: 12, padding: 10, fontWeight: 800, fontSize: 16, minWidth: 0 }} />
        <button className="btn small" disabled={!title.trim()} onClick={() => { act({ type: "title", title }); setTitle(""); }}>Save</button>
      </div>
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

createRoot(document.getElementById("root")!).render(<PhoneApp />);
