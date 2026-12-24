# Reprise! — notes for Claude

A phones-plus-TV team singing game on Cloudflare Workers + Durable Objects (one
object per room). The game rules live in `shared/engine.ts` as a pure reducer;
`worker/index.ts` hosts rooms; `web/src/host.tsx` is the TV, `web/src/phone.tsx`
the phones.

## Commands

- `npm test`, `npm run typecheck` before every commit.
- `npm run dev` serves everything at http://127.0.0.1:8787 (rebuild the screens
  with `npm run build`; the Worker reloads on save).
- `npm run bots -- 5` in a second terminal: creates a room, prints the TV and
  phone links, and fills it with bots once a human joins (the human is VIP).
- `npm run sim` plays a scripted full game against the running server.
- Deploy: `npm run deploy` (wrangler, logged in as the owner's personal
  Cloudflare account). Live at https://sing.kennystetler.com. GitHub Actions
  doesn't deploy (no secrets set).

## Music (TV)

- `web/src/common/music.ts` loops the owner's "Boardgame Bounce" (each game has its own
  track; Wisecrack! has "Buant Boardgame Swing"). It's silent from the moment a word shows
  until the singing is judged (`musicFits`), so it never plays over a singer.
- Move the mouse on the TV for Music and volume; M toggles it.
- No announcer here: the owner wants that only in Wisecrack!.

## Realtime and cost rules (free plan)

Read `REALTIME-GUIDE.md` before touching `worker/index.ts` or `web/src/common/net.ts`.
The short version:

- Daily caps, reset 00:00 UTC: 100k DO requests, 100k DO rows written,
  13,000 GB-s DO duration, 100k Worker requests. Incoming WebSocket messages
  count 20:1 toward DO requests; outgoing messages are free.
- One hibernatable WebSocket per screen (`ctx.acceptWebSocket`); the server
  pushes state; nothing polls.
- Heartbeat is the plain string `ping`, answered by
  `setWebSocketAutoResponse` so it never wakes the room.
- Countdowns run on the screens from server deadlines; the room's one alarm is
  set only at the next real deadline, **never in the past**, and not rewritten
  when unchanged.
- One storage row per real game change; connect/disconnect aren't saved.
- Clients reconnect with 1 s to 30 s backoff plus jitter, one socket at a time;
  close codes 4000-4998 from the server mean "stop retrying".
- Target: well under 5,000 DO requests per room per 3-hour game night. Measure
  any change to the connection code with the method in the guide.

## Hosting passcode

Opening a room needs the host pass from the lobby at play.kennystetler.com (`worker/lobby.ts` asks it).
Joining is open to anyone. `npm run dev` leaves hosting open (`OPEN_HOSTING`); never set that on the live site.
