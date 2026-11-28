// A 3D die: six pipped faces, thrown across the floor with bounces and a shadow,
// tumbling to rest on the rolled value.
import { useEffect, useRef, type CSSProperties } from "react";
import { PIPS } from "./ui";

/** Which face sits where on the cube (opposite faces add to 7). */
const FACES: { value: number; transform: string }[] = [
  { value: 1, transform: "rotateY(0deg)" },
  { value: 6, transform: "rotateY(180deg)" },
  { value: 3, transform: "rotateY(90deg)" },
  { value: 4, transform: "rotateY(-90deg)" },
  { value: 2, transform: "rotateX(90deg)" },
  { value: 5, transform: "rotateX(-90deg)" },
];
/** Cube rotation [x, y] that turns each value toward the viewer. */
const REST: Record<number, [number, number]> = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] };

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;

/** Height above the floor (0..1) at time t: a falling entry, then three shrinking bounces. */
function bounce(t: number): number {
  const arc = (u: number, peak: number) => peak * 4 * u * (1 - u);
  if (t < 0.3) return 0.85 * (1 - (t / 0.3) ** 2);
  if (t < 0.58) return arc((t - 0.3) / 0.28, 0.34);
  if (t < 0.78) return arc((t - 0.58) / 0.2, 0.12);
  if (t < 0.9) return arc((t - 0.78) / 0.12, 0.035);
  return 0;
}

export const THROW_MS = 1700;

/**
 * @param from  where the throw starts: from a side of the stage, dropped from above, or no throw (static).
 * @param travel  horizontal distance of a side throw, in px.
 * @param height  how high it bounces, in px.
 */
export function Die3D({ value, size, from = "static", travel = 0, height = 0, idle = false, dim = false }: {
  value: number; size: number; from?: "left" | "right" | "drop" | "static"; travel?: number; height?: number; idle?: boolean; dim?: boolean;
}) {
  const pos = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const [rx, ry] = REST[value] ?? [0, 0];

  useEffect(() => {
    if (from === "static" || !pos.current || !cube.current || !shadow.current) return;
    const x0 = from === "left" ? -travel : from === "right" ? travel : 0;
    const spinX = 360 * (2 + Math.floor(Math.random() * 2)) + Math.random() * 120;
    const spinY = 360 * (1 + Math.floor(Math.random() * 2)) + Math.random() * 120;
    const dirY = from === "right" ? -1 : 1;
    const N = 48;
    const posFrames: Keyframe[] = [];
    const cubeFrames: Keyframe[] = [];
    const shadowFrames: Keyframe[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = x0 * (1 - easeOutCubic(t));
      const h = from === "drop" ? Math.max(0, bounce(t) * 1.1) : bounce(t);
      const y = -h * height;
      const p = easeOutQuart(Math.min(1, t / 0.88));
      posFrames.push({ offset: t, transform: `translate(${x}px, ${y}px)` });
      cubeFrames.push({ offset: t, transform: `rotateX(${rx + spinX * (1 - p)}deg) rotateY(${ry + dirY * spinY * (1 - p)}deg)` });
      shadowFrames.push({ offset: t, transform: `translateX(${x}px) scale(${1 - 0.55 * h})`, opacity: 0.55 - 0.35 * h });
    }
    const opts: KeyframeAnimationOptions = { duration: THROW_MS, easing: "linear", fill: "both" };
    const a = [pos.current.animate(posFrames, opts), cube.current.animate(cubeFrames, opts), shadow.current.animate(shadowFrames, opts)];
    return () => a.forEach((x) => x.cancel());
  }, [from, travel, height, rx, ry]);

  return (
    <div className={`die3d${idle ? " idle" : ""}${dim ? " dim" : ""}`} style={{ "--s": `${size}px` } as CSSProperties}>
      <div className="die3d-shadow" ref={shadow} />
      <div className="die3d-pos" ref={pos}>
        <div className="die3d-tilt">
          <div className="die3d-cube" ref={cube} style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}>
            {FACES.map((f) => (
              <div key={f.value} className="die3d-face" style={{ transform: `${f.transform} translateZ(calc(var(--s) / 2))` }}>
                {Array.from({ length: 9 }, (_, i) => (PIPS[f.value].includes(i) ? <i key={i} /> : <span key={i} />))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
