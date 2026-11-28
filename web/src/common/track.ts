// Geometry for the winding board on the TV: spaces laid evenly along a path
// that runs between the stage panels, plus each team's progress trail.

export interface Pt { x: number; y: number }

export interface TrackLayout {
  /** Center of each board space, START first and the Grand Finale last. */
  tiles: Pt[];
  /** Distance along the path to each space. */
  cum: number[];
  total: number;
  spacing: number;
}

const segLengths = (path: Pt[]) => path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));

/** The point at distance L along a polyline (clamped to its ends). */
export function pointAt(path: Pt[], L: number): Pt {
  const segs = segLengths(path);
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    if (L <= acc + segs[i] || i === segs.length - 1) {
      const t = segs[i] > 0 ? Math.min(1, Math.max(0, (L - acc) / segs[i])) : 0;
      return { x: path[i].x + (path[i + 1].x - path[i].x) * t, y: path[i].y + (path[i + 1].y - path[i].y) * t };
    }
    acc += segs[i];
  }
  return path[0];
}

/** Spaces n points evenly along a polyline, the first and last on its ends. */
export function layoutTrack(path: Pt[], n: number): TrackLayout {
  const total = segLengths(path).reduce((a, b) => a + b, 0);
  const spacing = n > 1 ? total / (n - 1) : 0;
  const tiles: Pt[] = [];
  const cum: number[] = [];
  for (let k = 0; k < n; k++) {
    tiles.push(pointAt(path, k * spacing));
    cum.push(k * spacing);
  }
  return { tiles, cum, total, spacing };
}

/** The polyline from its start up to distance L. */
export function truncate(path: Pt[], L: number): Pt[] {
  const segs = segLengths(path);
  const out: Pt[] = [path[0]];
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    if (acc + segs[i] >= L) {
      const end = pointAt(path, L);
      if (end.x !== out[out.length - 1].x || end.y !== out[out.length - 1].y) out.push(end);
      return out;
    }
    acc += segs[i];
    out.push(path[i + 1]);
  }
  return out;
}

/**
 * Shifts a polyline of straight runs and right-angle turns sideways by d.
 * Positive d is to the left of the direction of travel (screen y points down).
 */
export function offsetPolyline(pts: Pt[], d: number): Pt[] {
  if (pts.length < 2) return pts;
  const normals = pts.slice(1).map((p, i) => {
    const dx = p.x - pts[i].x;
    const dy = p.y - pts[i].y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dy / len, y: -dx / len };
  });
  return pts.map((p, i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    // On a straight run both normals match; at a right-angle turn their sum is the miter.
    const same = Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
    const nx = same ? a.x : a.x + b.x;
    const ny = same ? a.y : a.y + b.y;
    return { x: p.x + nx * d, y: p.y + ny * d };
  });
}

/** An SVG path string through the points. */
export const toPathD = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
