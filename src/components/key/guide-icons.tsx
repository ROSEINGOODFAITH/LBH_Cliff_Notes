import type { CSSProperties, ReactNode } from "react";

/**
 * Small line icons for the gift step, the "What not to do" guide and the
 * in-store video card. Same fine brushed-gold line as the key artwork: a thin
 * stroke that runs dark gold → pale gold → dark gold. Decorative by default
 * (the words next to an icon carry the meaning).
 */
const PATHS = {
  /** Gift box with a bow. */
  box: (
    <>
      <rect x="4" y="10" width="16" height="10" rx="1.5" />
      <rect x="3" y="6.5" width="18" height="3.5" rx="1" />
      <path d="M12 6.5V20M12 6.5c-1.2-3-4.6-3.2-4.6-1.2 0 1.4 2.4 1.4 4.6 1.2zm0 0c1.2-3 4.6-3.2 4.6-1.2 0 1.4-2.4 1.4-4.6 1.2z" />
    </>
  ),
  /** Two chain links. */
  link: (
    <>
      <path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.1 1.1" />
      <path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.1-1.1" />
    </>
  ),
  /** Till receipt. */
  receipt: (
    <>
      <path d="M6.5 3.5h11v17l-2-1.4-1.8 1.4-1.7-1.4-1.7 1.4-1.8-1.4-2 1.4z" />
      <path d="M9.5 8h5M9.5 11h5M9.5 14h3" />
    </>
  ),
  /** Video camera. */
  camera: (
    <>
      <rect x="3" y="7" width="12.5" height="10" rx="2" />
      <path d="m15.5 10.6 5-2.6v8l-5-2.6" />
      <circle cx="7.4" cy="10.4" r=".9" />
    </>
  ),
  /** Megaphone, struck through: don't sell. */
  megaphone: (
    <>
      <path d="M4 10v4h3l7 4V6l-7 4z" />
      <path d="M17 9.5a3.5 3.5 0 0 1 0 5M7.5 14.2l1 4.3h2.2l-.8-3.4" />
      <path d="M4 4l16 16" />
    </>
  ),
  /** Fish hook. */
  hook: (
    <>
      <circle cx="13.5" cy="4.5" r="1.5" />
      <path d="M13.5 6v8.5a4.2 4.2 0 0 1-8.4 0v-2.2l3 2.6" />
    </>
  ),
  /** Viewfinder corners with a lens: a point of view. */
  angle: (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <circle cx="12" cy="12" r="3.4" />
    </>
  ),
  /** Swing tag: the label. */
  label: (
    <>
      <path d="M4 12.6V5.5A1.5 1.5 0 0 1 5.5 4h7.1l7.4 7.4-8.6 8.6z" />
      <circle cx="8.3" cy="8.3" r="1.2" />
    </>
  ),
  /** Speech bubble. */
  quote: (
    <>
      <path d="M4 5.5h16v10.5h-8.5L7 19.5v-3.5H4z" />
      <path d="M8.5 9.5h7M8.5 12.2h4.5" />
    </>
  ),
  /** A flat picture. */
  frame: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="m3.8 16 4.6-4.4 3.6 3.2 2.6-2.2 5.6 4.6" />
      <circle cx="15.6" cy="9" r="1.2" />
    </>
  ),
  /** Heart. */
  heart: <path d="M12 19.5s-7-4.3-7-9.3a3.9 3.9 0 0 1 7-2.3 3.9 3.9 0 0 1 7 2.3c0 5-7 9.3-7 9.3z" />,
  /** A face reacting. */
  face: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9 10v.6M15 10v.6" />
      <ellipse cx="12" cy="15" rx="2" ry="2.3" />
    </>
  ),
  /** Shop shelf with bottles. */
  shelf: (
    <>
      <path d="M3.5 11h17M3.5 20h17M4.5 4v16M19.5 4v16" />
      <path d="M8 11V7.5h2.5V11M9.2 7.5V6M13.5 11V8h3v3M15 8V6.3M8 20v-4h3v4M14 20v-3h2.5v3" />
    </>
  ),
  /** Podium. */
  rank: (
    <>
      <path d="M9 20V9h6v11M3.5 20v-7H9M15 15h5.5v5M3 20h18" />
      <path d="M12 12v4" />
    </>
  ),
  /** Instant photo: a memory. */
  memory: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="1.5" />
      <rect x="7.5" y="6" width="9" height="8" />
      <path d="M9.5 17.3h5" />
    </>
  ),
  /** Bag. */
  bag: (
    <>
      <path d="M5 9h14l-1 11H6z" />
      <path d="M9 9V7a3 3 0 0 1 6 0v2" />
    </>
  ),
  /** Passing it on. */
  handoff: (
    <>
      <circle cx="6" cy="8" r="2.5" />
      <circle cx="18" cy="16" r="2.5" />
      <path d="M10.5 8h6.5v3.5M17 11.5l-2-2M17 11.5l2-2M13.5 16H7v-3.5M7 12.5l-2 2M7 12.5l2 2" />
    </>
  ),
  /** Sun and moon: one day. */
  day: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 2.5v1M8 12.5v1M2.5 8h1M12.5 8h1M4.1 4.1l.7.7M11.2 11.2l.7.7M11.9 4.1l-.7.7" />
      <path d="M20 15.5a4.5 4.5 0 1 1-4.8-5.9 3.6 3.6 0 0 0 4.8 5.9z" />
    </>
  ),
  /** Eye with a line through it: a blind test. */
  blind: (
    <>
      <path d="M3 12s3.3-5.5 9-5.5S21 12 21 12s-3.3 5.5-9 5.5S3 12 3 12z" />
      <circle cx="12" cy="12" r="2.3" />
      <path d="M5 19 19 5" />
    </>
  ),
  /** # */
  hash: <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h15.5M4 15h15.5" />,
  /** QR. */
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2.5v2.5H14zM18 14h2M14 18.5v1.5h2.5M19.5 17.5V20" />
    </>
  ),
  /** Map pin: your store. */
  pin: (
    <>
      <path d="M12 21s6.5-6 6.5-11a6.5 6.5 0 0 0-13 0c0 5 6.5 11 6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  /** Open book: the guide. */
  book: (
    <>
      <path d="M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" />
      <path d="M12 6.5V20" />
    </>
  ),
  /** Arrow up out of a tray: upload / send it in. */
  upload: (
    <>
      <path d="M12 15.5V4.5M7.5 8.8 12 4.3l4.5 4.5" />
      <path d="M4.5 14.5v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3.5" />
    </>
  ),
  /** Fragrance bottle with a spray of scent. */
  bottle: (
    <>
      <rect x="6" y="10" width="9" height="10.5" rx="2" />
      <path d="M8.8 10V7.2h3.4V10M9.6 7.2V5.2h1.8" />
      <path d="M15.5 4.5l1.2-.6M16 6.6h1.6M15.5 8.6l1.2.6M19.5 3.6l.6-.3M20 6.6h.6M19.5 9.6l.6.3" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  cross: <path d="M6 6l12 12M18 6 6 18" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  /** Arrow leaving the box: opens in a new tab. */
  out: <path d="M10 5H5v14h14v-5M13 4h7v7M20 4l-9 9" />,
} satisfies Record<string, ReactNode>;

export type GuideIconName = keyof typeof PATHS;

/** A gold line icon. `plain` draws it in the current text colour instead (for use on gold or pale fills). */
export function GuideIcon({ name, size = 22, plain, strokeWidth = 1.5, style }: { name: GuideIconName; size?: number; plain?: boolean; strokeWidth?: number; style?: CSSProperties }) {
  const id = `gi-${name}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={plain ? "currentColor" : `url(#${id})`} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flexShrink: 0, ...style }}>
      {!plain && (
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="2" y1="3" x2="22" y2="21">
            <stop offset="0" stopColor="#b08a40" />
            <stop offset=".3" stopColor="#f7e6b3" />
            <stop offset=".55" stopColor="#c9a558" />
            <stop offset=".8" stopColor="#f3dc9c" />
            <stop offset="1" stopColor="#a9823a" />
          </linearGradient>
        </defs>
      )}
      {PATHS[name]}
    </svg>
  );
}

/** The icon on a black disc with a hairline gold ring: the same black-and-gold as the key. */
export function IconDisc({ name, size = 44, icon }: { name: GuideIconName; size?: number; icon?: number }) {
  return (
    <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: size, height: size, borderRadius: 9999, background: "#0b0a09", boxShadow: "inset 0 0 0 1px rgba(230,199,128,.45)" }}>
      <GuideIcon name={name} size={icon ?? Math.round(size * 0.5)} />
    </span>
  );
}
