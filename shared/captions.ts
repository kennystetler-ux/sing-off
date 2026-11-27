// The announcer's lines. {team}, {other}, {word}, {name} are filled in.
export const LINES = {
  lobby: [
    "Grab your phones. Warm up those pipes.",
    "The stage is set. The microphone is imaginary. The pressure is real.",
    "Waiting for the VIP to start the show.",
  ],
  initiative: ["Captains, roll for the first song!", "Highest roll sings first. No pressure."],
  initiativeTie: ["A tie! Roll again, captains.", "Dead even. Do it over!"],
  firstTeam: ["{team} won the roll and goes first!", "{team} takes the stage first. Good luck!"],
  turn: [
    "{team}, roll the die!",
    "{team}, your captain has the die.",
    "Over to {team}. Roll it!",
  ],
  word: ["Sing a song with the word \"{word}\"!", "\"{word}\" is the word. Go!", "Find a song with \"{word}\" in it!"],
  category: ["{word}. Any song that fits!", "Category time: {word}."],
  pvp: ["Player versus player! Captains, pick your best singer.", "It's a duel! Choose your champions."],
  tvp: ["Team versus player! {other}, pick one brave soul to face all of {team}."],
  accepted: [
    "Accepted! Over to {team}.",
    "That counts! {team}, you're up.",
    "Nice one. {team}, match that!",
    "The judges allow it. {team}, your move.",
  ],
  rejected: ["Nope! The clock is running, {team}.", "Not quite. Keep thinking, {team}!", "The judges say no. Try another!"],
  stumped: [
    "{loser} is stumped! {team} takes the die.",
    "Time! {loser} ran out of songs. {team} wins the round.",
    "Silence from {loser}! The round goes to {team}.",
    "{loser} has left the building. Round to {team}!",
  ],
  finale: [
    "{team} has reached the Grand Finale! {other}, choose their word.",
    "It's the Grand Finale for {team}. {other}, pick the word they must sing.",
  ],
  finaleFailed: ["{team} stumbles in the finale! {other} gets the die.", "So close, {team}! The die goes to {other}."],
  speed: [
    "{team} survives the sing-off! Now: every other word on the card in 30 seconds!",
    "Speed round! {team}, sing them all, fast!",
  ],
  speedConfirm: ["All done? {other}, any objections?", "Every word sung! {other}, do you accept?"],
  speedFailed: ["The buzzer beats {team}! The die goes to {other}.", "Out of time, {team}! {other} rolls next."],
  win: ["{team} wins the game! Take a bow!", "Encore! Encore! {team} are your champions!"],
  paused: ["Paused. Catch your breath."],
};

export type LineKey = keyof typeof LINES;

export function fill(line: string, vars: Record<string, string>): string {
  return line.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}
