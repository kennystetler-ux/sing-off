import type { Hat } from "../../../shared/types";

/** A round singer face with an open mouth and a hat. */
export function Avatar({ color, hat, size = 64, singing = false, dim = false }: {
  color: string; hat: Hat | string; size?: number; singing?: boolean; dim?: boolean;
}) {
  return (
    <svg className={`avatar${singing ? " singing" : ""}`} width={size} height={size * 1.1} viewBox="0 0 100 110" style={{ opacity: dim ? 0.4 : 1 }} aria-hidden>
      <circle cx="50" cy="66" r="34" fill={color} stroke="#1a0306" strokeWidth="4" />
      <circle cx="38" cy="60" r="5" fill="#1a0306" />
      <circle cx="62" cy="60" r="5" fill="#1a0306" />
      <circle cx="40" cy="58" r="1.6" fill="#fff" />
      <circle cx="64" cy="58" r="1.6" fill="#fff" />
      {singing ? (
        <ellipse cx="50" cy="81" rx="8" ry="10" fill="#1a0306" />
      ) : (
        <path d="M38 76 Q50 88 62 76" fill="none" stroke="#1a0306" strokeWidth="4" strokeLinecap="round" />
      )}
      <circle cx="28" cy="74" r="5" fill="#ff8fab" opacity="0.6" />
      <circle cx="72" cy="74" r="5" fill="#ff8fab" opacity="0.6" />
      <HatShape hat={hat} />
    </svg>
  );
}

function HatShape({ hat }: { hat: string }) {
  const ink = "#1a0306";
  switch (hat) {
    case "party":
      return (
        <g stroke={ink} strokeWidth="3" strokeLinejoin="round">
          <path d="M34 38 L50 2 L66 38 Z" fill="#ff4fa3" />
          <path d="M40 26 L60 26 M45 15 L55 15" stroke="#ffe066" strokeWidth="4" />
          <circle cx="50" cy="3" r="5" fill="#ffe066" />
        </g>
      );
    case "top":
      return (
        <g stroke={ink} strokeWidth="3">
          <rect x="22" y="34" width="56" height="8" rx="3" fill="#222" />
          <rect x="32" y="4" width="36" height="32" rx="3" fill="#222" />
          <rect x="32" y="26" width="36" height="7" fill="#e03131" />
        </g>
      );
    case "cowboy":
      return (
        <g stroke={ink} strokeWidth="3" strokeLinejoin="round">
          <path d="M8 36 Q50 52 92 36 Q80 44 50 44 Q20 44 8 36 Z" fill="#a0522d" />
          <path d="M30 38 Q28 12 40 10 Q50 18 60 10 Q72 12 70 38 Z" fill="#b5651d" />
          <path d="M31 31 Q50 36 69 31" fill="none" stroke="#5c2e0e" strokeWidth="5" />
        </g>
      );
    case "crown":
      return (
        <g stroke={ink} strokeWidth="3" strokeLinejoin="round">
          <path d="M26 40 L24 12 L38 26 L50 6 L62 26 L76 12 L74 40 Z" fill="#ffd43b" />
          <circle cx="50" cy="30" r="4" fill="#e03131" />
          <circle cx="36" cy="33" r="3" fill="#4dabf7" />
          <circle cx="64" cy="33" r="3" fill="#4dabf7" />
        </g>
      );
    case "beanie":
      return (
        <g stroke={ink} strokeWidth="3">
          <path d="M18 44 Q18 8 50 8 Q82 8 82 44 Z" fill="#4dabf7" />
          <rect x="16" y="36" width="68" height="12" rx="5" fill="#1c7ed6" />
          <circle cx="50" cy="7" r="7" fill="#fff" />
        </g>
      );
    case "chef":
      return (
        <g stroke={ink} strokeWidth="3">
          <path d="M28 40 L28 24 Q14 22 18 10 Q24 0 36 6 Q42 -4 56 2 Q66 -4 74 8 Q86 14 72 24 L72 40 Z" fill="#fff" />
          <path d="M28 33 L72 33" stroke="#ccc" />
        </g>
      );
    case "propeller":
      return (
        <g stroke={ink} strokeWidth="3">
          <path d="M20 42 Q20 14 50 14 Q80 14 80 42 Z" fill="#ff922b" />
          <path d="M20 42 Q20 14 50 14 L50 42 Z" fill="#fcc419" />
          <path d="M50 14 L50 6" />
          <g className="prop">
            <ellipse cx="38" cy="5" rx="12" ry="3.5" fill="#e03131" />
            <ellipse cx="62" cy="5" rx="12" ry="3.5" fill="#1c7ed6" />
          </g>
        </g>
      );
    case "bucket":
      return (
        <g stroke={ink} strokeWidth="3" strokeLinejoin="round">
          <path d="M14 42 L28 18 L72 18 L86 42 Z" fill="#69db7c" />
          <path d="M28 18 Q50 8 72 18" fill="#8ce99a" />
        </g>
      );
    case "viking":
      return (
        <g stroke={ink} strokeWidth="3" strokeLinejoin="round">
          <path d="M22 26 Q10 20 8 2 Q20 10 28 18 Z" fill="#f8f9fa" />
          <path d="M78 26 Q90 20 92 2 Q80 10 72 18 Z" fill="#f8f9fa" />
          <path d="M20 44 Q20 12 50 12 Q80 12 80 44 Z" fill="#adb5bd" />
          <path d="M20 40 L80 40" stroke="#868e96" strokeWidth="6" />
        </g>
      );
    default:
      return null;
  }
}
