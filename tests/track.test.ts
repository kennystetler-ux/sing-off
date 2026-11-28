import { describe, expect, it } from "vitest";
import { layoutTrack, offsetPolyline, pointAt, truncate } from "../web/src/common/track";

// Along the bottom, up, across the top, down: the TV board's shape.
const path = [{ x: 0, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];

describe("winding board geometry", () => {
  it("puts START and the finale on the ends and spaces the rest evenly", () => {
    const { tiles, spacing, total } = layoutTrack(path, 38);
    expect(total).toBe(300);
    expect(tiles).toHaveLength(38);
    expect(tiles[0]).toEqual({ x: 0, y: 100 });
    expect(tiles[37].x).toBeCloseTo(100);
    expect(tiles[37].y).toBeCloseTo(100);
    for (let i = 1; i < tiles.length; i++) {
      // Straight-line distance never exceeds the spacing along the path.
      expect(Math.hypot(tiles[i].x - tiles[i - 1].x, tiles[i].y - tiles[i - 1].y)).toBeLessThanOrEqual(spacing + 1e-9);
    }
  });
  it("finds points around corners", () => {
    expect(pointAt(path, 60)).toEqual({ x: 60, y: 100 });
    expect(pointAt(path, 110)).toEqual({ x: 60, y: 50 });
    expect(pointAt(path, 999)).toEqual({ x: 100, y: 100 });
  });
  it("cuts a trail at a distance, keeping the corners passed", () => {
    expect(truncate(path, 0)).toEqual([{ x: 0, y: 100 }]);
    expect(truncate(path, 110)).toEqual([{ x: 0, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 50 }]);
    expect(truncate(path, 160)).toEqual([{ x: 0, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 0 }]);
  });
  it("offsets a trail to one side of the road, mitering the corners", () => {
    // Travelling right then up: "left" is up, then left.
    const left = offsetPolyline([{ x: 0, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 0 }], 5);
    expect(left).toEqual([{ x: 0, y: 95 }, { x: 55, y: 95 }, { x: 55, y: 0 }]);
    const right = offsetPolyline([{ x: 0, y: 100 }, { x: 60, y: 100 }, { x: 60, y: 0 }], -5);
    expect(right).toEqual([{ x: 0, y: 105 }, { x: 65, y: 105 }, { x: 65, y: 0 }]);
  });
});
