// Opening a room needs the host passcode, which the lobby (play.kennystetler.com) keeps for every game.
// It hands out a cookie; this asks the lobby whether the one that came with a request is good.

export interface LobbyEnv {
  LOBBY: Fetcher;
  /** "1" on a developer's computer only: anyone may open a room. */
  OPEN_HOSTING?: string;
}

const json = (data: unknown, status: number) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Null when this browser may open a room; otherwise what to answer. `lobby` is where to enter the passcode. */
export async function refuseHost(request: Request, env: LobbyEnv): Promise<Response | null> {
  if (env.OPEN_HOSTING === "1") return null;
  try {
    const r = await env.LOBBY.fetch("https://play.kennystetler.com/api/door?game=reprise", { headers: { cookie: request.headers.get("cookie") ?? "" } });
    const door = (await r.json()) as { unlocked: boolean; lobby: string };
    return door.unlocked ? null : json({ error: "Start games from the lobby.", lobby: door.lobby }, 401);
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't check the host passcode. Try again." }, 503);
  }
}

/** Puts a new room on the lobby's Open Games list, with the city it was opened from. The game goes on either way. */
export async function listRoom(request: Request, env: LobbyEnv, code: string): Promise<void> {
  if (env.OPEN_HOSTING === "1") return;
  const { city, region, country } = (request.cf ?? {}) as { city?: string; region?: string; country?: string };
  const place = [city, region ?? country].filter((x, i, all) => x && all.indexOf(x) === i).join(", ");
  try {
    await env.LOBBY.fetch("https://play.kennystetler.com/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: request.headers.get("cookie") ?? "" },
      body: JSON.stringify({ game: "reprise", code, place }),
    });
  } catch (e) {
    console.error("Couldn't list the room:", e);
  }
}

/** Whether this browser has a host's pass. The lobby checks that it's a real one. */
export const fromHost = (request: Request) => /(?:^|;\s*)host_pass=/.test(request.headers.get("cookie") ?? "");
