# Reprise!

A Jackbox-style team singing party game, built on the mechanics of the 1989 board game *Encore*. One screen (a TV or laptop) is the stage; everyone's phone is a controller. Two teams take turns singing songs that contain a word or fit a category until one team is stumped. First team to reach the Grand Finale and win it takes the game.

It runs on Cloudflare Workers with one Durable Object per game room, on the free plan.

## How to play

1. Open **`/host`** on the TV or laptop and click **Host a game**. Click once more on that screen if it asks, to turn on sound.
2. Everyone opens the site on their phone (or scans the QR code), types the 4-letter room code and their name, and picks a color and hat.
3. The first person in is the **VIP**: they set the rules and card packs and tap **Everybody's in!**
4. Captains roll for who goes first. On each turn the captain rolls, the token moves, and a word (or category) appears.
5. The team sings. Whoever starts a song taps **We're singing!**; the clock freezes and the other team's captain taps **Accept** or **Nope**. Nope restarts the same clock where it stopped. Accept hands a fresh 30 seconds to the other team.
6. Teams trade songs until one runs out of time. The other team wins the round and takes the die.
7. **1 v 1** spaces: each captain picks one singer before the word shows. **ALL v 1** spaces: the landing team sings together against one player the other team picks.
8. **Grand Finale:** the other team picks one word from the card. Win that sing-off, then sing a different song for every remaining word *and* the category in one 30-second speed round. The judge can strike any song; if it all stands, you win.

The VIP's phone has a **VIP** button during the game for pause, undo, skip card and end game. If the VIP's phone drops, any connected player can use those controls.

## Rules choices

The rules follow the 1989 Parker Brothers rulebook. Where it is silent, these house rules apply (all in `shared/engine.ts`):

| Situation | House rule |
| --- | --- |
| Words per song | 8 (1989 rules); the VIP can set 4 to 12 |
| Board | 50 spaces + finale (the VIP can set 20 to 70): 20% category, about 5% each of 1 v 1 and ALL v 1 (VIP can choose none, a few or lots), the rest words in 4 colors |
| Judge doesn't answer | Waits as long as it takes; the clock stays frozen while the song goes on (the VIP can turn on auto-accept) |
| Finale team wins the sing-off but misses the speed round | Die passes to the other team |
| Finale team gets the die back | Plays the finale again with a new card, no roll |
| Speed round | Clock never freezes until every item is checked; the judge then has 6+ seconds to strike one |
| Nobody judges their own team | Not even the VIP |

## Run it locally

```bash
npm install
npm test          # 30 rule tests
npm run dev       # builds the screens, starts the Worker at http://localhost:8787
```

Open `http://localhost:8787/host` for the TV and `http://localhost:8787` on phones (use your computer's LAN address on real phones). To play-test alone, run `npm run bots -- 5` in a second terminal while `npm run dev` is running: it creates a room, prints the TV and phone links, and fills the room with 5 bots once you join. `npm run sim` plays a full game with bot phones against the running server and checks about 25 behaviors.

## Deploy to Cloudflare

1. Push this repo to GitHub.
2. In Cloudflare, create an API token from the **Edit Cloudflare Workers** template.
3. In the GitHub repo: **Settings → Secrets and variables → Actions**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Push to `main`. The workflow tests, builds and runs `wrangler deploy`. The game appears at `https://sing-off.<your-subdomain>.workers.dev`.

To use your own domain, uncomment the `routes` line in `wrangler.jsonc` (for example `sing.yourdomain.com`).

Or deploy from your computer: `npx wrangler login` then `npm run deploy`.

## Project layout

| Path | What it is |
| --- | --- |
| `shared/engine.ts` | The whole game as a pure function `(state, action, now) → state`. Every rule lives here. |
| `shared/deck.ts` | The original starter deck: 200 cards in 6 packs (General, Hymns & gospel, Kids, Oldies, Country, Christmas). |
| `shared/captions.ts` | The announcer's lines. |
| `worker/index.ts` | The Worker and the `Room` Durable Object: WebSockets, alarms for the clocks, saving, undo, cleanup. |
| `web/src/host.tsx` | The TV main screen. |
| `web/src/phone.tsx` | The phone controller. |
| `tests/engine.test.ts` | Rule tests. |
| `scripts/simulate-game.mjs` | Full-game bot test over real WebSockets. |

## Adding cards

In the lobby, the VIP opens **Settings, card packs & players** and pastes lines like:

```
love, mountain, umbrella, tuba, Songs about trains
```

Four words (easiest first) and a category per line. Custom cards last for that room. To add permanent packs, add a `PackSource` in `shared/deck.ts`.
