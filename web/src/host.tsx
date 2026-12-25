import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import "./common/style.css";
import { ask, useRoom, useTicker, useWakeLock, secondsLeft, type RoomConn } from "./common/net";
import { Safety } from "./common/Safety";
import { recall, remember } from "./common/store";
import { Avatar } from "./common/Avatar";
import { TimerRing, teamMembers, wordColor, clockNow, verb } from "./common/ui";
import { sfx, unlockAudio, announce } from "./common/sound";
import { musicFits, musicPrefs, playMusic, setMusicPrefs } from "./common/music";
import { layoutTrack, offsetPolyline, toPathD, truncate, type Pt } from "./common/track";
import { Die3D, THROW_MS } from "./common/Die3D";
import { Confetti, Graffiti, Stamp, pickCheer, useMoments, type Moment } from "./common/fx";
import { PACKS } from "../../shared/deck";
import type { GameView, TeamId } from "../../shared/types";

function HostApp() {
  const [code, setCode] = useState<string | null>(() => new URLSearchParams(location.search).get("room") ?? recall("hostRoom", "session"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [audioOn, setAudioOn] = useState(false);

  const create = async () => {
    unlockAudio();
    setAudioOn(true);
    setBusy(true);
    setErr(null);
    try {
      const data = await ask<{ code?: string; error?: string; lobby?: string }>("/api/rooms", { method: "POST" });
      if (data.lobby) return location.replace(data.lobby);
      if (!data.code) throw new Error(data.error ?? "Couldn't create a room.");
      remember("hostRoom", data.code, "session");
      history.replaceState(null, "", `/host?room=${data.code}`);
      setCode(data.code);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!code) {
    return (
      <div className="start-screen">
        <Curtain />
        <div className="stack" style={{ alignItems: "center", gap: "2.4vw" }}>
          <div className="marquee pop"><h1 className="logo">REPRISE!</h1></div>
          <p className="sub">The team singing game. Phones are the controllers; this screen is the stage.</p>
          <button className="btn" style={{ fontSize: "2vw", padding: "1.2vw 3vw", borderRadius: "1vw" }} onClick={create} disabled={busy}>
            {busy ? "Opening the stage..." : "Host a game"}
          </button>
          {err && <p style={{ color: "#ff8a8f", fontWeight: 700 }}>{err}</p>}
        </div>
      </div>
    );
  }
  return <Stage code={code} audioOn={audioOn} onAudio={() => { unlockAudio(); setAudioOn(true); }} onReset={() => { remember("hostRoom", null, "session"); history.replaceState(null, "", "/host"); setCode(null); }} />;
}

function Stage({ code, audioOn, onAudio, onReset }: { code: string; audioOn: boolean; onAudio: () => void; onReset: () => void }) {
  const params = useMemo(() => ({ role: "host" }), []);
  const room = useRoom(code, params);
  const s = room.state;
  useWakeLock(true);
  useCues(room, audioOn);
  const music = !!s && room.status !== "gone" && musicFits(s.phase);
  useEffect(() => { if (audioOn) playMusic(music); }, [audioOn, music]);
  // Closing the room (or hosting another) shouldn't leave music running.
  useEffect(() => () => { playMusic(false); }, []);

  if (room.status === "gone" || (room.fatal && !s)) {
    return (
      <div className="start-screen">
        <Curtain />
        <div className="stack" style={{ alignItems: "center" }}>
          <h1 className="headline">That room has closed.</h1>
          <button className="btn pink" onClick={onReset}>Host a new game</button>
        </div>
      </div>
    );
  }
  if (!s) return <div className="start-screen"><Curtain /><h1 className="headline pulse">Connecting...</h1></div>;

  return (
    <div className="host" onClick={audioOn ? undefined : onAudio}>
      <Curtain />
      {s.phase === "lobby" ? <Lobby s={s} code={code} /> : <Game s={s} room={room} code={code} />}
      <div className="reactions">
        {room.reactions.map((r) => (
          <div key={r.id} className="reaction" style={{ left: `${r.x}%` }}>
            {r.emoji}
            <small style={{ color: r.color }}>{r.name}</small>
          </div>
        ))}
      </div>
      {audioOn && <MusicControls />}
      {!audioOn && <div className="conn">Click anywhere on this screen to turn on sound.</div>}
      {room.status !== "open" && <div className="conn">Reconnecting...</div>}
    </div>
  );
}

/** Music on/off and volume, shown when the mouse moves. The M key works any time. */
function MusicControls() {
  const [prefs, setPrefs] = useState(musicPrefs);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setShown(true); clearTimeout(t); t = setTimeout(() => setShown(false), 3000); };
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "m" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      setPrefs(setMusicPrefs({ on: !musicPrefs().on }));
      wake();
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div className={`music-controls${shown ? "" : " away"}`}>
      <button aria-pressed={prefs.on} onClick={() => setPrefs(setMusicPrefs({ on: !prefs.on }))}>{prefs.on ? "Music on" : "Music off"}</button>
      <input type="range" aria-label="Music volume" min={0} max={100} value={Math.round(prefs.volume * 100)}
        onChange={(e) => setPrefs(setMusicPrefs({ volume: Number(e.target.value) / 100 }))} />
    </div>
  );
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${location.origin}/?code=${code}`;
  useEffect(() => {
    if (canvas.current) QRCode.toCanvas(canvas.current, joinUrl, { width: 220, margin: 1, color: { dark: "#1a0306", light: "#ffffff" } });
  }, [joinUrl]);
  const packs = s.settings.packs.map((p) => PACKS.find((x) => x.id === p)?.name ?? "Custom").join(", ");
  return (
    <>
      <div className="host-top">
        <div />
        <Marquee code={code} />
        <div />
      </div>
      <div className="lobby">
        <div className="panel join-card">
          <div className="kicker">Grab your phone and go to</div>
          <div className="url">{location.host}</div>
          <div className="kicker">and enter the room code</div>
          <h2 className="code">{code}</h2>
          <canvas ref={canvas} />
          <div className="muted" style={{ fontSize: "1.2vw", fontWeight: 800 }}>or scan to join</div>
        </div>
        <div className="stack" style={{ minHeight: 0 }}>
          <div className="teams-cols">
            {([0, 1] as TeamId[]).map((t) => (
              <div key={t} className="panel team-col">
                <h2 style={{ color: s.teams[t].color }}>{s.teams[t].name}</h2>
                {teamMembers(s, t).length === 0 && <div className="muted" style={{ fontSize: "1.3vw", fontWeight: 700 }}>Waiting for singers...</div>}
                {teamMembers(s, t).map((p) => (
                  <div key={p.id} className={`member${p.connected ? "" : " offline"}`}>
                    <Avatar color={p.color} hat={p.hat} size={52} />
                    <span>{p.name}</span>
                    {s.teams[t].captainId === p.id && <span className="tag">CAPTAIN</span>}
                    {s.vipId === p.id && <span className="tag vip">VIP</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="panel rules-strip">
            <span className="muted">Rules: </span>sing at least <b>{s.settings.minWords} words</b> with the tune,{" "}
            <b>{s.settings.singSeconds} seconds</b> to start a song. Packs: <b>{packs}</b>
            {s.customCardCount > 0 && <> (+{s.customCardCount} custom cards)</>}.
          </div>
        </div>
      </div>
      <CaptionBar text={s.vipId ? `${s.players[s.vipId]?.name ?? "The VIP"} is the VIP and starts the show from their phone.` : s.caption} />
    </>
  );
}

// ------------------------------------------------------------------ game

function Game({ s, room, code }: { s: GameView; room: RoomConn; code: string }) {
  const r = s.round;
  const timed = ["sing", "judge", "speed", "speedConfirm", "reveal"].includes(s.phase);
  useTicker(timed, 100);
  const active: TeamId | null = r && ["sing", "judge", "speed", "speedConfirm"].includes(s.phase) ? r.turn : s.control;
  const stageRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const moments = useMoments(s);
  useMomentSounds(moments);
  const has = (k: Moment["kind"]) => moments.some((m) => m.kind === k);
  return (
    <>
      <div className="host-top">
        <TeamCard s={s} t={0} active={active} />
        <Marquee code={code} small flash={has("finale") || has("win")} />
        <TeamCard s={s} t={1} active={active} right />
      </div>
      <div className="stage" ref={stageRef}>
        <Track s={s} stage={stageRef} main={mainRef} side={sideRef} />
        <div className={`panel stage-main${has("rejected") ? " shake-hard" : ""}`} ref={mainRef}>
          <StageMain s={s} now={clockNow(s, room.now())} />
          <MomentLayer s={s} moments={moments} />
          {s.paused && <div className="overlay"><h1 className="headline">Paused</h1></div>}
        </div>
        <div className="panel stage-side" ref={sideRef}>
          <SidePanel s={s} />
        </div>
      </div>
      <CaptionBar text={s.caption} />
      <ConfettiLayer s={s} moments={moments} />
    </>
  );
}

/** Viewport width percentage in px (the 3D die is sized in px). */
const vw = (n: number) => (window.innerWidth * n) / 100;

const ROUND_STAMP = { stumped: "STUMPED!", speedFailed: "OUT OF TIME!", finaleFailed: "SO CLOSE!" } as const;

/** Graffiti and stamps over the main panel. */
function MomentLayer({ s, moments }: { s: GameView; moments: Moment[] }) {
  if (moments.length === 0) return null;
  return (
    <div className="moment-layer">
      {moments.map((m) => {
        const color = s.teams[m.team].color;
        switch (m.kind) {
          case "accepted":
            return <Graffiti key={m.id} text={pickCheer(m.id)} sub={m.name} color={color} rotate={m.id % 2 ? -7 : 5} life={2300} />;
          case "rejected":
            return <Stamp key={m.id} text="NOPE!" />;
          case "roundOver":
            return <Stamp key={m.id} text={ROUND_STAMP[m.reason ?? "stumped"]} size="6vw" life={2600} />;
          case "finale":
            return <Stamp key={m.id} text="GRAND FINALE" tone="gold" size="5.4vw" life={2400} />;
          case "win":
            return <Graffiti key={m.id} text={`${s.teams[m.team].name.toUpperCase()} WIN!`} color={color} size="6.4vw" rotate={-5} life={5000} />;
        }
      })}
    </div>
  );
}

/** Confetti over the whole screen for round and game wins, from the winning team's side. */
function ConfettiLayer({ s, moments }: { s: GameView; moments: Moment[] }) {
  const bursts = moments.filter((m) => m.kind === "roundOver" || m.kind === "win" || m.kind === "finale");
  if (bursts.length === 0) return null;
  return (
    <div className="confetti-layer">
      {bursts.map((m) => {
        const colors = [s.teams[m.team].color, "#f2c14e", "#ffe39a", "#fff3dc"];
        const side = m.team === 0 ? 18 : 82;
        if (m.kind === "win") {
          return [18, 50, 82].map((x, i) => <Confetti key={`${m.id}-${i}`} colors={colors} x={x} y={i === 1 ? 45 : 12} count={90} spread={1.3} />);
        }
        if (m.kind === "finale") return <Confetti key={m.id} colors={["#f2c14e", "#ffe39a", "#fff3dc"]} x={50} y={14} count={60} />;
        return <Confetti key={m.id} colors={colors} x={side} y={12} count={80} />;
      })}
    </div>
  );
}

/** One sound per new moment. */
function useMomentSounds(moments: Moment[]) {
  const heard = useRef(new Set<number>());
  useEffect(() => {
    for (const m of moments) {
      if (heard.current.has(m.id)) continue;
      heard.current.add(m.id);
      if (m.kind === "accepted") sfx.spray();
      else if (m.kind === "rejected" || m.kind === "roundOver") { sfx.stamp(); if (m.kind === "roundOver") setTimeout(sfx.pop, 250); }
      else if (m.kind === "win") { sfx.spray(); sfx.pop(); setTimeout(sfx.pop, 400); }
      else if (m.kind === "finale") { sfx.stamp(); sfx.pop(); }
    }
  }, [moments]);
}

function TeamCard({ s, t, active, right }: { s: GameView; t: TeamId; active: TeamId | null; right?: boolean }) {
  const team = s.teams[t];
  const total = s.board.length - 1;
  const state = active === null ? "" : active === t ? " on" : " off";
  const won = s.stats.teams[t].roundsWon;
  return (
    <div className={`panel team-card${right ? " right" : ""}${state}`}>
      {active === t && <span className="on-stage pop">ON STAGE</span>}
      <span className="swatch-bar" style={{ background: team.color }} />
      <div style={{ minWidth: 0 }}>
        <h2 style={{ color: team.color }}>{team.name}</h2>
        <div className="score">
          {team.position >= total ? "In the Grand Finale!" : `Space ${team.position} of ${total}`} · {won} round{won === 1 ? "" : "s"}
        </div>
      </div>
      <div className="faces grow" style={{ justifyContent: right ? "flex-start" : "flex-end" }}>
        {teamMembers(s, t).map((p) => (
          <span key={p.id} className="face" title={team.captainId === p.id ? `${p.name} (captain)` : p.name}>
            <Avatar color={p.color} hat={p.hat} size={34} dim={!p.connected}
              singing={s.phase === "judge" && s.round?.pendingPlayerId === p.id} />
            {team.captainId === p.id && <span className="captain-crown" aria-label="Captain">👑</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

function CaptionBar({ text }: { text: string }) {
  return (
    <div className="panel caption-bar">
      <span className="mic">♪</span>
      <span key={text} className="pop">{text}</span>
    </div>
  );
}

function PromptCard({ s, small = false }: { s: GameView; small?: boolean }) {
  const p = s.round?.prompt;
  if (!p) return null;
  return (
    <div className="stack pop" style={{ alignItems: "center", gap: "0.8vw" }}>
      <div className="kicker">{p.isCategory ? "Category" : "Sing a song with the word"}</div>
      <div key={p.text} className={`ticket${p.isCategory ? " cat" : ""}${small ? " small" : ""}`} style={{ background: wordColor(p.color) }}>
        {p.text}
      </div>
    </div>
  );
}

function StageMain({ s, now }: { s: GameView; now: number }) {
  const r = s.round;
  const teamName = (t: TeamId) => s.teams[t].name;
  const nameOf = (id: string | null) => (id ? s.players[id]?.name ?? "?" : "");
  switch (s.phase) {
    case "initiative":
      return (
        <>
          <div className="kicker">Who sings first?</div>
          <h1 className="headline">Captains, roll the die!</h1>
          <div className="row" style={{ gap: "6vw", marginTop: "2vw" }}>
            {([0, 1] as TeamId[]).map((t) => (
              <div key={t} className="stack" style={{ alignItems: "center" }}>
                <div style={{ height: "11vw", display: "grid", alignItems: "end" }}>
                  {s.initiative[t] === null
                    ? <Die3D value={1} size={vw(7)} idle dim />
                    : <Die3D key={`i${s.seq}-${t}-${s.initiative[t]}`} value={s.initiative[t]!} size={vw(7)} from="drop" height={vw(6)} />}
                </div>
                <div className="sub" style={{ color: s.teams[t].color }}>{teamName(t)}</div>
              </div>
            ))}
          </div>
        </>
      );
    case "initiativeResult":
      return <h1 className="headline pop">{teamName(s.control!)} {verb(teamName(s.control!), "goes", "go")} first!</h1>;
    case "turn":
      return (
        <>
          <TurnBanner s={s} t={s.control!} />
          <h1 className="headline">Roll the die!</h1>
          <div style={{ margin: "2.4vw 0 1.4vw" }}><Die3D value={5} size={vw(7)} idle /></div>
          <p className="sub">Captain {nameOf(s.teams[s.control!].captainId)} has it.</p>
        </>
      );
    case "moving":
      return (
        <>
          <div className="dice-floor">
            <Die3D key={`roll-${s.phaseEndsAt}`} value={s.lastRoll?.value ?? 1} size={vw(8)}
              from={s.lastRoll!.team === 0 ? "left" : "right"} travel={vw(24)} height={vw(11)} />
          </div>
          <h1 className="headline pop" style={{ marginTop: "2vw", animationDelay: `${THROW_MS - 150}ms` }}>
            {teamName(s.lastRoll!.team)} rolled a {s.lastRoll?.value}!
          </h1>
        </>
      );
    case "pickSingers": {
      const title = r?.kind === "pvp" ? "Player vs. Player" : "Team vs. Player";
      return (
        <>
          <div className="kicker">{title}</div>
          <h1 className="headline">{r?.kind === "pvp" ? "Captains, pick your singer!" : `${teamName(other(r!.startedBy))}, pick one singer!`}</h1>
          <p className="sub">
            {r?.kind === "pvp"
              ? "One singer per team. Only those two may sing this round. No helping!"
              : `All of ${teamName(r!.startedBy)} ${verb(teamName(r!.startedBy), "sings", "sing")} together. ${teamName(other(r!.startedBy))} sends one brave player to face them alone.`}
          </p>
          <div className="row" style={{ gap: "6vw", marginTop: "2vw" }}>
            {([0, 1] as TeamId[]).map((t) => {
              const picked = r!.singers[t];
              const needs = r!.needsPick.includes(t);
              const whole = !needs && !picked;
              return (
                <div key={t} className="stack" style={{ alignItems: "center" }}>
                  {picked ? <Avatar color={s.players[picked]?.color ?? "#fff"} hat={s.players[picked]?.hat ?? "none"} size={130} /> : <div style={{ fontSize: "7vw" }}>{whole ? "👥" : "❔"}</div>}
                  <div className="sub" style={{ color: s.teams[t].color }}>{teamName(t)}</div>
                  <div className="sub">{picked ? nameOf(picked) : whole ? "Whole team" : "Choosing..."}</div>
                </div>
              );
            })}
          </div>
        </>
      );
    }
    case "reveal":
      return (
        <>
          <ShowdownBanner s={s} />
          <PromptCard s={s} />
          <p className="sub">{teamName(r!.startedBy)} {verb(teamName(r!.startedBy), "sings", "sing")} first. Get ready...</p>
          <div className="chunky" style={{ fontSize: "5vw" }}>{Math.max(1, Math.ceil(((s.phaseEndsAt ?? now) - now) / 1000))}</div>
        </>
      );
    case "sing":
    case "judge": {
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      const singer = r!.singers[r!.turn];
      return (
        <>
          <ShowdownBanner s={s} />
          <TurnBanner s={s} t={r!.turn} />
          <PromptCard s={s} small />
          <div className="row" style={{ gap: "3vw", marginTop: "1.5vw" }}>
            <TimerRing seconds={secs} total={s.settings.singSeconds} size="12vw" />
            <div className="stack" style={{ alignItems: "flex-start", textAlign: "left" }}>
              {s.phase === "sing" ? (
                <h2 className="headline" style={{ fontSize: "3vw" }}>
                  {singer ? `${nameOf(singer)}, find a song!` : "Find a song!"}
                </h2>
              ) : (
                <>
                  <div className="row">
                    <Avatar color={s.players[r!.pendingPlayerId ?? ""]?.color ?? "#fff"} hat={s.players[r!.pendingPlayerId ?? ""]?.hat ?? "none"} size={90} singing />
                    <h2 className="headline" style={{ fontSize: "2.6vw" }}>{teamName(r!.turn)} {verb(teamName(r!.turn), "has", "have")} a song!</h2>
                  </div>
                  <div className="sub">
                    {teamName(other(r!.turn))}: accept or nope?
                    {r!.judgeDeadline ? ` Auto-accept in ${Math.ceil(Math.max(0, r!.judgeDeadline - now) / 1000)}...` : ""}
                  </div>
                </>
              )}
              <div className="sub" style={{ fontSize: "1.2vw" }}>{s.settings.minWords}+ words, sung with the tune</div>
            </div>
          </div>
        </>
      );
    }
    case "roundOver": {
      const res = r!.result!;
      return (
        <>
          <div className="kicker">{res.reason === "stumped" ? "Stumped!" : res.reason === "speedFailed" ? "Out of time!" : "So close!"}</div>
          <h1 className="headline pop">{teamName(res.winner)} {verb(teamName(res.winner), "wins", "win")} the round!</h1>
          <p className="sub">{r!.songs.length} song{r!.songs.length === 1 ? "" : "s"} this round. {teamName(res.winner)} {verb(teamName(res.winner), "takes", "take")} the die.</p>
        </>
      );
    }
    case "finalePick":
      return (
        <>
          <div className="spotlight" />
          <div className="kicker">Grand Finale</div>
          <h1 className="headline pop">{teamName(r!.finale!.team)} {verb(teamName(r!.finale!.team), "is", "are")} one step from glory!</h1>
          <p className="sub">{teamName(other(r!.finale!.team))} {verb(teamName(other(r!.finale!.team)), "is", "are")} choosing their word...</p>
        </>
      );
    case "speed":
    case "speedConfirm": {
      const secs = secondsLeft(now, r!.deadline, r!.frozenMs);
      return (
        <>
          <div className="spotlight" />
          <div className="row" style={{ gap: "2vw" }}>
            <TimerRing seconds={secs} total={s.settings.speedSeconds} size="10vw" />
            <div style={{ textAlign: "left" }}>
              <div className="kicker">Speed round · {s.settings.finaleWords} words each, all different songs</div>
              <h1 className="headline" style={{ fontSize: "3.2vw" }}>
                {s.phase === "speed" ? `${teamName(r!.finale!.team)}, sing them all!` : `${teamName(other(r!.finale!.team))}, any objections?`}
              </h1>
            </div>
          </div>
          <ul className="checklist">
            {r!.finale!.items.map((it, i) => (
              <li key={`${i}-${it.checked}`} className={it.checked ? "done pop" : ""}>
                <span className="box">{it.checked ? "✓" : ""}</span>
                <span>{it.isCategory ? `Category: ${it.label}` : it.label}</span>
              </li>
            ))}
          </ul>
        </>
      );
    }
    case "gameOver":
      return (
        <>
          <div className="spotlight" />
          <div className="kicker">Encore! Encore!</div>
          <h1 className="headline pop" style={{ color: s.winner !== null ? s.teams[s.winner].color : undefined }}>
            {s.winner !== null ? `${teamName(s.winner)} ${verb(teamName(s.winner), "wins", "win")}!` : "Game over"}
          </h1>
          <div className="awards">
            {(s.awards ?? []).map((a, i) => {
              const p = a.playerId ? s.players[a.playerId] : null;
              return (
                <div key={i} className="panel award pop" style={{ animationDelay: `${0.3 + i * 0.4}s` }}>
                  <h3 className="chunky">{a.title}</h3>
                  {p ? <Avatar color={p.color} hat={p.hat} size={80} /> : <div style={{ fontSize: "4vw" }}>🏆</div>}
                  <div style={{ fontSize: "1.6vw", fontWeight: 900 }}>{p ? p.name : a.team !== null ? teamName(a.team) : ""}</div>
                  <p>{a.blurb}</p>
                </div>
              );
            })}
          </div>
          <p className="sub" style={{ marginTop: "1.5vw" }}>The VIP can start a new game from their phone.</p>
        </>
      );
    default:
      return null;
  }
}

const other = (t: TeamId): TeamId => (t === 0 ? 1 : 0);
const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** The house: velvet curtain and a gold-fringed valance. */
function Curtain() {
  return <><div className="curtain" /><div className="valance" /></>;
}

/** The marquee sign with the room code. */
function Marquee({ code, small = false, flash = false }: { code: string; small?: boolean; flash?: boolean }) {
  return (
    <div className={`marquee${flash ? " flash" : ""}`} style={small ? { fontSize: "2.6vw" } : undefined}>
      <h1 className="logo">REPRISE!</h1>
      <div className="room-code">{small ? <>{location.host} · </> : "ROOM "}<b>{code}</b></div>
    </div>
  );
}

/** "THE CROONERS' TURN" in the team's color. */
function TurnBanner({ s, t }: { s: GameView; t: TeamId }) {
  const team = s.teams[t];
  return (
    <div key={t} className="turn-banner pop" style={{ color: team.color }}>
      <span className="dot" style={{ background: team.color }} />{possessive(team.name)} turn
    </div>
  );
}

/** Reminds everyone who may sing on a 1 v 1 or ALL v 1 space. */
function ShowdownBanner({ s }: { s: GameView }) {
  const r = s.round;
  if (!r || (r.kind !== "pvp" && r.kind !== "tvp")) return null;
  const name = (id: string | null) => (id ? s.players[id]?.name ?? "?" : "?");
  const face = (id: string | null) => {
    const p = id ? s.players[id] : null;
    return p ? <Avatar color={p.color} hat={p.hat} size={44} /> : null;
  };
  if (r.kind === "pvp") {
    return (
      <div className="showdown-banner pop">
        <b>1 v 1</b>
        {face(r.singers[0])}<span style={{ color: s.teams[0].color }}>{name(r.singers[0])}</span>
        <span className="muted">vs</span>
        {face(r.singers[1])}<span style={{ color: s.teams[1].color }}>{name(r.singers[1])}</span>
        <span className="muted">· only they may sing</span>
      </div>
    );
  }
  const team = r.startedBy;
  const solo = r.singers[other(team)];
  return (
    <div className="showdown-banner pop">
      <b>ALL v 1</b>
      <span style={{ color: s.teams[team].color }}>All of {s.teams[team].name}</span>
      <span className="muted">vs</span>
      {face(solo)}<span style={{ color: s.teams[other(team)].color }}>{name(solo)}</span>
    </div>
  );
}

function SidePanel({ s }: { s: GameView }) {
  const r = s.round;
  return (
    <>
      <h3>This round</h3>
      {!r || r.songs.length === 0 ? (
        <div className="muted" style={{ fontWeight: 700, fontSize: "1.05vw" }}>Songs sung this round show up here.</div>
      ) : (
        <ul className="songs">
          {r.songs.slice(-9).map((song, i) => (
            <li key={i}>
              <span className="dot" style={{ background: s.teams[song.team].color }} />
              <span className="grow" style={{ fontWeight: 800 }}>{song.title ?? (song.playerId ? `${s.players[song.playerId]?.name ?? "?"}'s song` : "A song")}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grow" />
      <div className="side-foot">
        Card {s.cardsUsed} · {s.settings.singSeconds}s clock
      </div>
    </>
  );
}

// ------------------------------------------------------------------ board

/** Where the stage panels sit, so the board can wind through the gaps between them. */
interface StageBox { w: number; h: number; mainL: number; mainT: number; mainR: number; mainB: number; sideL: number; sideR: number }

function useStageBox(stage: RefObject<HTMLDivElement | null>, main: RefObject<HTMLDivElement | null>, side: RefObject<HTMLDivElement | null>) {
  const [box, setBox] = useState<StageBox | null>(null);
  // A plain effect, not a layout effect: the panels' refs attach after this component's layout effects run.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      if (!main.current || !side.current) return;
      const r = el.getBoundingClientRect();
      const m = main.current.getBoundingClientRect();
      const sd = side.current.getBoundingClientRect();
      setBox({ w: r.width, h: r.height, mainL: m.left - r.left, mainT: m.top - r.top, mainR: m.right - r.left, mainB: m.bottom - r.top, sideL: sd.left - r.left, sideR: sd.right - r.left });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage, main, side]);
  return box;
}

/**
 * The route wraps all the way around the main panel, then heads for the finale: START at the
 * top near the gap, left along the top, down the left side, right along the bottom, up between
 * the panels, over the top of "This round", and down its right side to the Grand Finale.
 */
function windingPath(b: StageBox): Pt[] {
  const yTop = b.mainT / 2;
  const yBottom = (b.mainB + b.h) / 2;
  const xLeft = b.mainL / 2;
  const xGap = (b.mainR + b.sideL) / 2;
  const xRight = (b.sideR + b.w) / 2;
  // Start a little short of the gap so the loop can come back up past it.
  const startX = xGap - Math.max(b.mainT * 1.4, (xGap - xLeft) * 0.08);
  return [
    { x: startX, y: yTop },
    { x: xLeft, y: yTop },
    { x: xLeft, y: yBottom },
    { x: xGap, y: yBottom },
    { x: xGap, y: yTop },
    { x: xRight, y: yTop },
    { x: xRight, y: yBottom },
  ];
}

const TILE_LABEL: Record<string, string> = { start: "START", category: "CAT", pvp: "1 v 1", tvp: "ALL v 1", finale: "★" };

function Track({ s, stage, main, side }: {
  s: GameView; stage: RefObject<HTMLDivElement | null>; main: RefObject<HTMLDivElement | null>; side: RefObject<HTMLDivElement | null>;
}) {
  const box = useStageBox(stage, main, side);
  const shown = useSteppedPositions(s);
  if (!box) return <div className="track" />;
  const path = windingPath(box);
  const n = s.board.length;
  const geo = layoutTrack(path, n);
  const gutter = Math.min(box.mainT, box.h - box.mainB, box.mainL, box.sideL - box.mainR);
  const ts = Math.min(geo.spacing * 0.8, gutter * 0.74);
  const half = ts / 2;
  const trailOffset = half + ts * 0.16;
  const roadHalf = half + ts * 0.3;
  const roadD = toPathD(path);
  return (
    <div className="track" style={{ "--ts": `${ts}px` } as CSSProperties}>
      <svg aria-hidden>
        <path d={roadD} className="road-edge" strokeWidth={roadHalf * 2 + 4} />
        <path d={roadD} className="road" strokeWidth={roadHalf * 2} />
        {([0, 1] as TeamId[]).map((t) => {
          const trail = offsetPolyline(truncate(path, geo.cum[shown[t]] ?? 0), t === 0 ? trailOffset : -trailOffset);
          return trail.length > 1 ? (
            <path key={t} d={toPathD(trail)} className="trail" style={{ stroke: s.teams[t].color, "--c": s.teams[t].color } as CSSProperties} />
          ) : null;
        })}
      </svg>
      {s.board.map((sp, i) => {
        const p = geo.tiles[i];
        const scale = sp.type === "finale" ? 1.55 : sp.type === "start" ? 1.2 : 1;
        const reached = shown[0] >= i || shown[1] >= i;
        return (
          <div key={i} className={`tile ${sp.type}${reached ? " reached" : ""}`}
            style={{ left: p.x, top: p.y, width: ts * scale, height: ts * scale, ...(sp.type === "word" ? { background: wordColor(sp.color) } : {}) }}>
            {TILE_LABEL[sp.type] ?? ""}
            {sp.type === "finale" && <small>FINALE</small>}
          </div>
        );
      })}
      {([0, 1] as TeamId[]).map((t) => {
        const p = geo.tiles[Math.min(shown[t], n - 1)];
        const off = (t === 0 ? -1 : 1) * ts * 0.3;
        return (
          <span key={t} className="token" style={{ left: p.x + off, top: p.y + off, width: ts * 0.52, height: ts * 0.52, "--c": s.teams[t].color } as CSSProperties}>
            <i key={shown[t]} />
          </span>
        );
      })}
    </div>
  );
}

/** Walks each token one space at a time toward its real position, after the thrown die lands. */
function useSteppedPositions(s: GameView): [number, number] {
  const [shown, setShown] = useState<[number, number]>([s.teams[0].position, s.teams[1].position]);
  const target0 = s.teams[0].position;
  const target1 = s.teams[1].position;
  const phase = useRef(s.phase);
  phase.current = s.phase;
  useEffect(() => {
    const startAt = Date.now() + (phase.current === "moving" ? THROW_MS : 0);
    const t = setInterval(() => {
      if (Date.now() < startAt) return;
      setShown(([a, b]) => {
        if (a === target0 && b === target1) return [a, b];
        const na = a === target0 ? a : a + Math.sign(target0 - a);
        const nb = b === target1 ? b : b + Math.sign(target1 - b);
        sfx.step();
        return [na, nb];
      });
    }, 300);
    return () => clearInterval(t);
  }, [target0, target1]);
  return shown;
}

// ------------------------------------------------------------------ sound cues

function useCues(room: RoomConn, audioOn: boolean) {
  const s = room.state;
  const prev = useRef<GameView | null>(null);
  const lastSecond = useRef<number | null>(null);
  useTicker(audioOn && !!s && (s.phase === "sing" || s.phase === "speed"), 200);

  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!s || !p || !audioOn) return;
    if (Object.keys(s.players).length > Object.keys(p.players).length) sfx.join();
    if (s.phase !== p.phase) {
      if (s.phase === "moving") {
        sfx.roll();
        // In time with the die's three bounces (see Die3D).
        [0.3, 0.58, 0.78].forEach((t, i) => setTimeout(() => sfx.bounce(i), t * THROW_MS));
      }
      if (s.phase === "reveal") sfx.reveal();
      if (s.phase === "finalePick") sfx.drumroll();
      if (s.phase === "speed" && p.phase !== "speedConfirm") sfx.fanfare();
      if (s.phase === "gameOver") sfx.win();
      if (s.phase === "roundOver") sfx.buzzer();
      if (p.phase === "judge" && s.phase === "sing") {
        if (s.round && p.round && s.round.turn !== p.round.turn) sfx.ding();
        else sfx.nope();
      }
      if (p.phase === "speedConfirm" && s.phase === "speed") sfx.nope();
    }
    if (s.initiative.some((v, i) => v !== null && p.initiative[i] === null)) sfx.roll();
    if (s.caption !== p.caption && s.settings.announcerAudio) announce(s.caption);
  }, [s, audioOn]);

  // Countdown beeps in the last 10 seconds.
  if (s && audioOn && (s.phase === "sing" || s.phase === "speed") && s.round?.deadline && !s.paused) {
    const secs = Math.ceil((s.round.deadline - room.now()) / 1000);
    if (secs !== lastSecond.current) {
      lastSecond.current = secs;
      if (secs <= 10 && secs > 0) (secs <= 3 ? sfx.warn : sfx.tick)();
    }
  }
}

createRoot(document.getElementById("root")!).render(<Safety><HostApp /></Safety>);
