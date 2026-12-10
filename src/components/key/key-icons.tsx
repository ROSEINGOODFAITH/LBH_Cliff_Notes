import type { CSSProperties, ReactNode } from "react";

/**
 * THE KEY — icon set. Fine gold line icons drawn to sit next to the brushed-gold
 * key artwork: 24px grid, 1.5 stroke, round caps and joins, no fills.
 *
 * Every icon takes a `label` (what it stands for). By default the icon is an
 * image with that name. Pass `quiet` when the words right next to it already
 * say the same thing, so a screen reader does not read it twice; the label
 * still shows as the hover title.
 *
 * `tone`: "gold" (brushed gold, for dark cards), "deep" (dark gold, for greige
 * cards) or "current" (takes the text colour). The gold tones use the shared
 * gradients from <KeyIconDefs />, with a flat gold fallback if it is missing.
 */
export type IconTone = "gold" | "deep" | "current";

export interface IconProps {
  label: string;
  quiet?: boolean;
  size?: number;
  tone?: IconTone;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

const PAINT: Record<IconTone, string> = {
  gold: "url(#ki-gold) #e6c780",
  deep: "url(#ki-deep) #8a6420",
  current: "currentColor",
};

function Svg({ label, quiet, size = 24, tone = "gold", strokeWidth = 1.5, className, style, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={PAINT[tone]}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flexShrink: 0, ...style }}
      {...(quiet ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
    >
      <title>{label}</title>
      {children}
    </svg>
  );
}

/** Render once per page: the two brushed-gold gradients the icons stroke with. */
export function KeyIconDefs() {
  const stops = (c: string[]) => c.map((color, i) => <stop key={i} offset={i / (c.length - 1)} stopColor={color} />);
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <linearGradient id="ki-gold" gradientUnits="userSpaceOnUse" x1="2" y1="3" x2="22" y2="21">
          {stops(["#b48a3e", "#f3dc9c", "#c39a4c", "#f7e6b3", "#b08a40"])}
        </linearGradient>
        <linearGradient id="ki-deep" gradientUnits="userSpaceOnUse" x1="2" y1="3" x2="22" y2="21">
          {stops(["#6f4f17", "#a9823a", "#7d5e26", "#b08a40", "#6f4f17"])}
        </linearGradient>
      </defs>
    </svg>
  );
}

/** A fragrance bottle: Bottles Sold. */
export function IconBottle(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="9.75" y="2.5" width="4.5" height="3.25" rx=".9" />
      <path d="M11 5.75V7.5M13 5.75V7.5" />
      <rect x="6.5" y="7.5" width="11" height="14" rx="2.5" />
      <path d="M9.5 13h5M9.5 16h3" />
    </Svg>
  );
}

/** A coin: money earned. */
export function IconCoin(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M14.3 9.7c-.4-.9-1.2-1.4-2.3-1.4-1.3 0-2.2.7-2.2 1.75 0 2.6 4.6 1.2 4.6 3.9 0 1.1-1 1.85-2.4 1.85-1.2 0-2.1-.55-2.5-1.5M12 6.75V8.3M12 15.8v1.45" />
    </Svg>
  );
}

/** A banknote: money paid out. */
export function IconBanknote(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.75" y="6.5" width="18.5" height="11" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M5.9 12h.4M17.7 12h.4" />
    </Svg>
  );
}

/** An hourglass: a sale still being checked. */
export function IconHourglass(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 3h10M7 21h10" />
      <path d="M8.25 3v3.5c0 2.2 3.75 3.6 3.75 5.5s-3.75 3.3-3.75 5.5V21" />
      <path d="M15.75 3v3.5c0 2.2-3.75 3.6-3.75 5.5s3.75 3.3 3.75 5.5V21" />
    </Svg>
  );
}

/** A clock: time left, or money on the way. */
export function IconClock(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 7.25V12l3 1.9" />
    </Svg>
  );
}

/**
 * A pot of coins: the quarterly bonus pot that the top sellers split.
 * `empty` leaves the coins out (nothing in the pot yet).
 */
export function IconPot({ empty, ...p }: IconProps & { empty?: boolean }) {
  return (
    <Svg {...p}>
      {!empty && (
        <>
          <circle cx="8.9" cy="6.3" r="1.9" />
          <circle cx="15.1" cy="6.3" r="1.9" />
          <circle cx="12" cy="3.9" r="1.9" />
        </>
      )}
      <rect x="4" y="8.5" width="16" height="2.5" rx="1.25" />
      <path d="M5.6 11c-.9 4.9 1.6 9.25 6.4 9.25s7.3-4.35 6.4-9.25" />
      <path d="M8.6 19.6 7.5 21.5M15.4 19.6l1.1 1.9" />
    </Svg>
  );
}

/** A trophy: in the top group that splits the pot. */
export function IconTrophy(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 4h8v5.5a4 4 0 0 1-8 0z" />
      <path d="M8 5.5H5.25v1.25A2.75 2.75 0 0 0 8 9.5M16 5.5h2.75v1.25A2.75 2.75 0 0 1 16 9.5" />
      <path d="M12 13.5V17M9.5 17h5v3h-5zM8 20h8" />
    </Svg>
  );
}

/** A skeleton key: a Key to invite a creator (and The Big Win). */
export function IconKey(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="7" cy="12" r="3.75" />
      <path d="M10.75 12H21M17.5 12v3M20.5 12v2.25" />
    </Svg>
  );
}

/** A closed lock: not unlocked yet. */
export function IconLock(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5.5" y="10.5" width="13" height="10" rx="2.25" />
      <path d="M8.5 10.5V7.75a3.5 3.5 0 0 1 7 0v2.75M12 14.5v2.25" />
    </Svg>
  );
}

/** An open lock: unlocked. */
export function IconUnlock(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5.5" y="10.5" width="13" height="10" rx="2.25" />
      <path d="M8.5 10.5V7.75a3.5 3.5 0 0 1 6.9-.85M12 14.5v2.25" />
    </Svg>
  );
}

/** A chat bubble: The Lounge. */
export function IconChat(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 5.5h16V16H10.5L6 19.5V16H4z" />
      <path d="M8.5 9.5h7M8.5 12.5h4.5" />
    </Svg>
  );
}

/** Two chain links: your link. */
export function IconLink(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M10.2 13.8a4 4 0 0 0 5.65 0l3-3a4 4 0 0 0-5.65-5.65L12 6.35" />
      <path d="M13.8 10.2a4 4 0 0 0-5.65 0l-3 3a4 4 0 0 0 5.65 5.65L12 17.65" />
    </Svg>
  );
}

/** A plus: add your post (same sign as the gold button in the tab bar). */
export function IconPlus(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 5.5v13M5.5 12h13" />
    </Svg>
  );
}

/** A camera: film it and post it. */
export function IconCamera(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 8.5h3.2l1.3-2h7l1.3 2H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13.5" r="3.25" />
    </Svg>
  );
}

/** A podium: the leaderboard. */
export function IconPodium(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 20V8.5h6V20M9 12.5H3.5V20M15 15h5.5v5M2.5 20h19" />
      <path d="M12 3.25v2.5M10.75 4.5h2.5" />
    </Svg>
  );
}

/** A receipt: an Ulta receipt. */
export function IconReceipt(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.5 3.5h11v17l-2.2-1.5-1.65 1.5L12 19l-1.65 1.5L8.7 19l-2.2 1.5z" />
      <path d="M9.5 8.5h5M9.5 12h5" />
    </Svg>
  );
}

/** An at sign: your handles. */
export function IconAt(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M15.5 8.5v4.75a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8" />
    </Svg>
  );
}

/** A map pin: where we ship to. */
export function IconPin(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 21.25s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z" />
      <circle cx="12" cy="10.25" r="2.4" />
    </Svg>
  );
}

/** A gift box: the Traveler Gift Box. */
export function IconGift(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3.5" y="8.25" width="17" height="4" rx="1" />
      <path d="M5.25 12.25v8h13.5v-8M12 8.25v12" />
      <path d="M12 8.25c-1.2-3.4-3.2-4.9-4.6-4.2-1.5.8-.9 3.6 4.6 4.2zM12 8.25c1.2-3.4 3.2-4.9 4.6-4.2 1.5.8.9 3.6-4.6 4.2z" />
    </Svg>
  );
}

/** An envelope: paid by email (PayPal). */
export function IconMail(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.75 7 8.25 6.25L20.25 7" />
    </Svg>
  );
}

/** A phone: paid to your phone (Venmo). */
export function IconPhone(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="7" y="2.75" width="10" height="18.5" rx="2.25" />
      <path d="M10.75 18.25h2.5" />
    </Svg>
  );
}

/** A shopping bag: store credit. */
export function IconBag(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.5 8.25h13l1 12.25h-15z" />
      <path d="M9 10.75V7a3 3 0 0 1 6 0v3.75" />
    </Svg>
  );
}

/** A form with a tick box: the tax form. */
export function IconForm(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.5 3.25h7.75l3.25 3.25v14.25h-11z" />
      <path d="M14.25 3.25V6.5h3.25M9.25 11h5.5M9.25 14h5.5M9.25 17h3" />
    </Svg>
  );
}

/** Two people: the army, together. */
export function IconPeople(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="9" cy="8.25" r="3" />
      <path d="M3.25 19.5c.4-3.4 2.7-5.5 5.75-5.5s5.35 2.1 5.75 5.5" />
      <path d="M15.25 5.6a3 3 0 0 1 0 5.3M17.5 14.4c1.8.8 3 2.6 3.25 5.1" />
    </Svg>
  );
}

/** Rising bars with an arrow: it grows as more is sold. */
export function IconRise(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4.5 20.5v-4M9.5 20.5v-7M14.5 20.5v-10M19.5 20.5V9" />
      <path d="M4.5 10.5 10 6l3 2.25 6.5-5M15.75 3.25h3.75V7" />
    </Svg>
  );
}

/** A circle with one slice pulled out: your cut. */
export function IconSlice(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M10.5 5.25A8.25 8.25 0 1 0 18.75 13.5H10.5z" />
      <path d="M13.5 2.75v7.75h7.75a7.75 7.75 0 0 0-7.75-7.75z" />
    </Svg>
  );
}

/** A check: done. */
export function IconCheck(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.5 12.5l4.2 4.2 8.8-9.2" />
    </Svg>
  );
}

/** A chevron: more inside. Points down; rotate it for other directions. */
export function IconChevron(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.5 9.5 12 15l5.5-5.5" />
    </Svg>
  );
}

/**
 * A lock whose body fills with gold as `progress` (0..1) grows, and swings open at 1.
 * Used for The Big Win unlock. `id` keeps the clip unique on the page.
 */
export function LockGauge({ progress, label, size = 28, tone = "deep", id = "ki-lock" }: { progress: number; label: string; size?: number; tone?: IconTone; id?: string }) {
  const p = Math.max(0, Math.min(1, progress));
  const open = p >= 1;
  const h = 10 * p;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={PAINT[tone]} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label} style={{ flexShrink: 0 }}>
      <title>{label}</title>
      <defs>
        <clipPath id={id}>
          <rect x="5.5" y="10.5" width="13" height="10" rx="2.25" />
        </clipPath>
      </defs>
      {h > 0 && <rect x="5.5" y={20.5 - h} width="13" height={h} fill={tone === "deep" ? "url(#ki-deep) #8a6420" : "url(#ki-gold) #e6c780"} fillOpacity={0.55} stroke="none" clipPath={`url(#${id})`} />}
      <rect x="5.5" y="10.5" width="13" height="10" rx="2.25" />
      <path d={open ? "M8.5 10.5V7.75a3.5 3.5 0 0 1 6.9-.85" : "M8.5 10.5V7.75a3.5 3.5 0 0 1 7 0v2.75"} />
      <path d="M12 14.5v2.25" />
    </svg>
  );
}

/* ---- My posts (appended) ---- */

/** The TikTok note: a post on TikTok. */
export function IconTikTok(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M13.25 4v10.5a3.25 3.25 0 1 1-3.25-3.25" />
      <path d="M13.25 4c.45 2.7 2.3 4.5 5 4.7" />
    </Svg>
  );
}

/** The Instagram camera: a post on Instagram. */
export function IconInstagram(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="4.25" y="4.25" width="15.5" height="15.5" rx="4.5" />
      <circle cx="12" cy="12" r="3.5" />
      <path d="M16.6 7.4v.01" />
    </Svg>
  );
}

/** Stacked clips: my posts. */
export function IconClips(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3.5" y="7" width="14" height="13" rx="2.5" />
      <path d="M7 3.75h11a2.5 2.5 0 0 1 2.5 2.5V16.5" />
      <path d="M9 11v5l4.25-2.5z" />
    </Svg>
  );
}

/** A power switch: end a link, or turn it back on. */
export function IconPower(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 3.5v7.75" />
      <path d="M7.4 6.6a7.25 7.25 0 1 0 9.2 0" />
    </Svg>
  );
}

/** A pencil: edit. */
export function IconPencil(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4.5 19.5l.95-4L16.2 4.75a1.65 1.65 0 0 1 2.35 0l.7.7a1.65 1.65 0 0 1 0 2.35L8.5 18.55z" />
      <path d="M14.6 6.4l3 3" />
    </Svg>
  );
}

/** A price tag: a discount code. */
export function IconTag(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3.5 11.9V5A1.5 1.5 0 0 1 5 3.5h6.9a1.5 1.5 0 0 1 1.06.44l7.1 7.1a1.5 1.5 0 0 1 0 2.12l-6.9 6.9a1.5 1.5 0 0 1-2.12 0l-7.1-7.1a1.5 1.5 0 0 1-.44-1.06z" />
      <path d="M8 8v.01" />
    </Svg>
  );
}

/** An arrow leaving a box: opens somewhere else. */
export function IconOpen(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M10 5.5H7a2.5 2.5 0 0 0-2.5 2.5v9A2.5 2.5 0 0 0 7 19.5h9a2.5 2.5 0 0 0 2.5-2.5v-3" />
      <path d="M13.5 4.5h6v6M19.5 4.5l-8.25 8.25" />
    </Svg>
  );
}

/* ---- Your path (appended) ---- */

/** A video camera: film a video (the in-store Ulta video on "Your path"). */
export function IconVideo(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.75" y="6.5" width="12.5" height="11" rx="2.25" />
      <path d="M15.25 10.4l5.1-2.9a.6.6 0 0 1 .9.52v7.96a.6.6 0 0 1-.9.52l-5.1-2.9" />
      <path d="M6.25 10h2.5" />
    </Svg>
  );
}

/** A box with an arrow going up out of it: share (the phone's share sheet). */
export function IconShare(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8.5 9.5H7A2.5 2.5 0 0 0 4.5 12v6A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5v-6A2.5 2.5 0 0 0 17 9.5h-1.5" />
      <path d="M12 14.5V3.5M8.5 7 12 3.5 15.5 7" />
    </Svg>
  );
}
