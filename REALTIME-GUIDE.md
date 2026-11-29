# Realtime party games on Cloudflare's free plan

How to build a phones-plus-TV game on Workers + Durable Objects without hitting the
free plan's daily caps. Learned the hard way: Reprise! once burned through the
100,000 Durable Object requests in a single game night because of one runaway alarm.

## The free plan limits

All of these reset at **00:00 UTC**. When one runs out, every call it covers fails
until the reset, so the game simply stops working.

| Limit | Per day |
| --- | --- |
| Durable Object requests | 100,000 |
| Durable Object rows written (storage) | 100,000 |
| Durable Object duration | 13,000 GB-s |
| Worker requests | 100,000 |

What counts:

- **DO requests:** every `stub.fetch()` or RPC call to the object, every WebSocket
  upgrade, every alarm that fires, and **incoming** WebSocket messages at **20:1**
  (20 messages from clients = 1 request). **Outgoing** messages (server to clients)
  are free.
- **Rows written:** every key in a `storage.put()`, every `storage.setAlarm()`, deletes.
- **Duration:** wall-clock time the object is awake (not hibernated), times 128 MB.
  A room woken every few seconds never hibernates and bills the whole evening.
- **Worker requests:** every request that runs the Worker script. Static assets
  served by the assets binding without `run_worker_first` don't count.

Budget for a game night (10 phones + 1 TV, 3 hours): aim for **well under 5,000
DO requests** and a few thousand rows written per room. That leaves room for
many families on the same account.

## The pattern

1. **One Durable Object per game room**, addressed by the room code
   (`idFromName(code)`).
2. **Each screen opens one WebSocket and keeps it.** The server pushes the full
   view on every change and on every (re)connect. Clients never poll, never fetch
   state over HTTP.
3. **Use the Hibernation API:** `this.ctx.acceptWebSocket(server)` plus
   `webSocketMessage` / `webSocketClose` / `webSocketError` handlers, never
   `server.accept()`. A room waiting on a judge for ten minutes then costs nothing.
   Keep per-socket data in `serializeAttachment()`; in-memory fields vanish when
   the object hibernates, so reload from storage in the constructor.
4. **Heartbeats that don't wake the room:** in the constructor,
   `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))`.
   Clients send the plain text `ping` every ~30 s and treat a missing `pong`
   (~10 s) as a dead connection. Never send JSON heartbeats the object must handle.
5. **Timers run on the screens.** The server stores an end timestamp
   (`deadline`) and sends `serverNow` with each state; screens count down
   locally. Estimate the clock offset from `serverNow - Date.now()` on each state
   message and keep the largest sample (it has the least network delay). No
   clock-sync pings needed.
6. **One alarm, at the next real deadline.** The server only needs to wake when
   something must happen without a player (a clock running out, an automatic
   phase change, idle cleanup). Remember the time you set and skip `setAlarm()`
   when it hasn't changed.
7. **Never set an alarm in the past.** It fires again immediately, and if the
   handler re-arms it in the past again you have an infinite loop billing a
   request and a row per firing (this is what burned Reprise!'s quota: idle
   cleanup re-armed "now" whenever a TV was still connected). Clamp to the future,
   and if ticking can't move a past-due deadline, ignore that deadline.
8. **Save once per real change.** One storage key for the game (`room`), written
   when the game actually changes. Extra keys (undo history, tokens) only when
   they change. Don't save connection flags: rebuild "who's online" from
   `ctx.getWebSockets()` when the room wakes.
9. **Reconnect with backoff and jitter:** 1 s, 2 s, 4 s ... capped at 30 s,
   times 0.75-1.25. Reset the backoff only after a connection has stayed up
   ~10 s (so flapping connections don't retry instantly). Keep exactly one socket
   per screen: don't open a new one while one is connecting or open. Reconnect
   immediately (backoff reset) on `visibilitychange` to visible and on `online`.
10. **Tell dead clients to stop.** If a screen connects to a room that no longer
    exists, accept the socket, send a "room closed" message and close with a
    4000-4998 code. A plain 404 on the upgrade looks like a network error and the
    screen retries forever. Clients treat 4000-4998 as "stop", anything else as
    "retry later".
11. **The Worker forwards only real game traffic to the object:** the WebSocket
    upgrade (`/ws/CODE`), creating a room, and checking a code exists. Static
    files come from the assets binding; set `run_worker_first` to just
    `["/api/*", "/ws/*"]` in `wrangler.jsonc`.
12. **Rate-limit chatty inputs** (emoji reactions, typing) on the server, and
    broadcast them (outgoing is free) rather than saving them.

## Checklist for a new game

- [ ] Room class uses `ctx.acceptWebSocket`, has `webSocketMessage/Close/Error`.
- [ ] Constructor sets the `ping`/`pong` auto-response and reloads state.
- [ ] No `setInterval`/`setTimeout` + `fetch` loops anywhere in the client.
- [ ] Client heartbeat is the plain string `ping`, every 30 s or slower.
- [ ] Countdowns render from `deadline` + clock offset; the server never ticks.
- [ ] `schedule()` never targets the past and skips unchanged alarms.
- [ ] One storage write per meaningful change; nothing saved on connect/disconnect.
- [ ] Reconnect backoff 1 s to 30 s with jitter; one socket per screen.
- [ ] Missing room: accept, explain, close with 4xxx; client stops.
- [ ] `run_worker_first` lists only the API and WebSocket paths.
- [ ] Measure before shipping (below).

## Measuring

Add a temporary log line for each billable event in the room (upgrade, message,
alarm, RPC, storage write, `setAlarm`), run `wrangler dev` on a spare port, and play
a simulated game with bots for a few minutes:

```bash
npx wrangler dev --port 8788 --persist-to /tmp/audit-state > /tmp/audit.log 2>&1 &
npm run bots -- 9 http://127.0.0.1:8788      # then join as the VIP and play
grep DOAUDIT /tmp/audit.log | sed 's/.*\] //' | sort | uniq -c | sort -rn
```

Requests = upgrades + alarms + RPCs + (incoming messages / 20). Rows = storage
keys written + `setAlarm` calls. Scale the sample to 3 hours. Also test the
idle cases: a TV left open on a finished game for hours, and a phone pointed at
a room that no longer exists. Those are where runaway costs hide. Remove the
logging before committing.

## What Reprise! measured

A 6-minute simulated game with 10 phones and a TV (15-second clocks and instant
judging, so busier than a real game), scaled to a 3-hour night for one room:

| | Before | After |
| --- | --- | --- |
| Normal play, DO requests | ~2,100 (incl. ~360 from phone heartbeats) | ~1,800 (heartbeats free) |
| Normal play, rows written | ~11,400 (3 keys + alarm per action) | ~7,500 (1 key per change, alarm only when it moves) |
| Room left idle 2 h with any screen open | **~13,700 requests/hour**, forever (alarm loop) | 1 alarm per 2 hours |
| Screen pointed at a closed room | ~450 requests/hour, forever | 1 request, then it stops |
| Room awake (duration) | the whole evening (pings every 15 s) | only while handling a message or alarm |

Normal play was never the problem: the alarm loop was. One TV left on the
final screen overnight (or a forgotten browser tab) used the whole day's
100,000 requests by itself. The remaining cost is mostly one alarm per phase
change (the server owns the clock) and one connection per screen per reconnect.
