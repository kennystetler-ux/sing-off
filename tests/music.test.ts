import { describe, expect, it } from "vitest";
import { musicFits } from "../web/src/common/music";

describe("background music", () => {
  it("is silent from the word showing until the singing is judged", () => {
    for (const p of ["reveal", "sing", "judge", "speed", "speedConfirm"] as const) expect(musicFits(p)).toBe(false);
  });
  it("plays the rest of the time", () => {
    for (const p of ["lobby", "initiative", "initiativeResult", "turn", "moving", "pickSingers", "roundOver", "finalePick", "gameOver"] as const) expect(musicFits(p)).toBe(true);
  });
});
