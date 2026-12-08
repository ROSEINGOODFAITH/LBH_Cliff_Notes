import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { initials } from "@/lib/key/lounge";
import { KEY_CONFIG } from "@/lib/key/config";

export const KEY_FONTS = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap";

/* ------------------------------------------------------------------ the key */

/**
 * Brushed-gold key (the brand mark). `no` prints on the bow under MEMBER,
 * `engraved` runs along the blade. `vertical` stands it on its head (Key Card).
 */
export function GoldKey({
  width = 220,
  no,
  engraved,
  id = "gk",
  vertical,
  decorative,
}: {
  width?: number;
  no?: string | number;
  engraved?: string | null;
  id?: string;
  vertical?: boolean;
  decorative?: boolean;
}) {
  const noText = no === undefined || no === null ? "" : typeof no === "number" ? String(no).padStart(4, "0") : no;
  const label = `Gold key${noText ? `, member number ${noText}` : ""}${engraved ? `, engraved ${engraved}` : ""}`;
  const w = vertical ? width : width;
  const h = vertical ? Math.round((width * 420) / 150) : Math.round((width * 150) / 420);
  return (
    <svg width={w} height={h} viewBox={vertical ? "0 0 150 420" : "0 0 420 150"} {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label })}>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2=".4">
          <stop offset="0" stopColor="#7d5e26" />
          <stop offset=".17" stopColor="#e8cd8a" />
          <stop offset=".33" stopColor="#a9823a" />
          <stop offset=".5" stopColor="#f7e6b3" />
          <stop offset=".67" stopColor="#b08a40" />
          <stop offset=".83" stopColor="#e2c47c" />
          <stop offset="1" stopColor="#8a6a2e" />
        </linearGradient>
        <linearGradient id={`${id}-d`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a9823a" />
          <stop offset=".5" stopColor="#e2c47c" />
          <stop offset="1" stopColor="#7d5e26" />
        </linearGradient>
      </defs>
      <g transform={vertical ? "translate(150,0) rotate(90)" : undefined}>
        <circle cx="75" cy="70" r="62" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth="1" />
        <circle cx="75" cy="70" r="48" fill={`url(#${id}-d)`} stroke="rgba(255,244,214,.55)" strokeWidth="1.2" />
        <circle cx="75" cy="70" r="41" fill="none" stroke="#7d5e26" strokeWidth=".8" strokeDasharray="1.5 3" />
        {noText ? (
          <>
            <text x="75" y="58" textAnchor="middle" fontFamily="Geist Mono, monospace" fontSize="7.5" letterSpacing="2.5" fill="#4a3510">
              MEMBER
            </text>
            <text x="75" y="91" textAnchor="middle" fontFamily="Instrument Serif, Georgia, serif" fontSize="30" fill="rgba(255,244,214,.55)">
              {noText}
            </text>
            <text x="75" y="89.8" textAnchor="middle" fontFamily="Instrument Serif, Georgia, serif" fontSize="30" fill="#4a3510">
              {noText}
            </text>
          </>
        ) : (
          <text x="75" y="74" textAnchor="middle" fontFamily="Geist Mono, monospace" fontSize="9" letterSpacing="2.5" fill="#4a3510">
            LBH
          </text>
        )}
        <rect x="134" y="51" width="16" height="38" rx="3" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
        <rect x="148" y="60" width="222" height="20" rx="4" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
        <rect x="150" y="61.5" width="218" height="2" rx="1" fill="rgba(255,248,226,.6)" />
        {engraved && (
          <>
            <text x="164" y="75.8" fontFamily="Geist Mono, monospace" fontSize="10" letterSpacing="3.5" fill="rgba(255,244,214,.7)">
              {engraved.toUpperCase().slice(0, 14)}
            </text>
            <text x="164" y="74.6" fontFamily="Geist Mono, monospace" fontSize="10" letterSpacing="3.5" fill="#4a3510">
              {engraved.toUpperCase().slice(0, 14)}
            </text>
          </>
        )}
        <path d="M318 78h52v44h-12v-12h-10v12h-10v-20h-10v14h-10z" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
        <rect x="366" y="53" width="10" height="34" rx="3" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
      </g>
    </svg>
  );
}

/** The key with its glow and a faded reflection underneath (Apply, Big Win, Key Card). */
export function KeyHero({ width, no, engraved, id, vertical, reflection = 44, tilt = -6 }: { width: number; no?: string | number; engraved?: string | null; id: string; vertical?: boolean; reflection?: number; tilt?: number }) {
  return (
    <div className="flex justify-center" style={{ transform: tilt ? `rotate(${tilt}deg)` : undefined }}>
      <div className="flex flex-col items-center">
        <div className="k-glow" style={{ lineHeight: 0 }}>
          <GoldKey width={width} no={no} engraved={engraved} id={id} vertical={vertical} />
        </div>
        <div aria-hidden="true" style={{ height: reflection, overflow: "hidden", marginTop: 6, lineHeight: 0 }}>
          <div style={{ transform: "scaleY(-1)", opacity: 0.3, WebkitMaskImage: "linear-gradient(to top, #000, transparent 45%)", maskImage: "linear-gradient(to top, #000, transparent 45%)", lineHeight: 0 }}>
            <GoldKey width={width} no={no} engraved={engraved} id={`${id}r`} vertical={vertical} decorative />
          </div>
        </div>
      </div>
    </div>
  );
}

const RANK = [
  { fill: "#e2c47c", stroke: "#7d5e26", name: "Gold" },
  { fill: "#dcdcdc", stroke: "#6f6f6f", name: "Silver" },
  { fill: "#b08a40", stroke: "#5e4518", name: "Brass" },
];

/** Little key for ranks 1–3 (gold, silver, brass). */
export function RankKey({ rank }: { rank: number }) {
  const c = RANK[rank - 1] ?? { fill: "#c4b9a8", stroke: "#6b6259", name: "Key" };
  return (
    <svg width="36" height="14" viewBox="0 0 44 18" role="img" aria-label={`${c.name} key, rank ${rank}`}>
      <rect x="16" y="7" width="26" height="4" rx="1.5" fill={c.fill} stroke={c.stroke} strokeWidth=".8" />
      <path d="M33 11h3v4h-3zM38 11h3v5h-3z" fill={c.fill} stroke={c.stroke} strokeWidth=".8" />
      <circle cx="9" cy="9" r="8.2" fill={c.fill} stroke={c.stroke} strokeWidth=".8" />
      <text x="9" y="12.2" textAnchor="middle" fontFamily="Geist Mono, monospace" fontSize="9" fontWeight="600" fill="#1a1206">
        {rank}
      </text>
    </svg>
  );
}

/** Rank cell: a key for the top 3, a mono number after that. */
export function RankMark({ rank, dark }: { rank: number; dark?: boolean }) {
  if (rank <= 3) return <RankKey rank={rank} />;
  return (
    <span style={{ display: "inline-flex", width: 44, fontFamily: "'Geist Mono', monospace", fontSize: 12, color: dark ? "#a69c8c" : "#4f4840", paddingLeft: 4 }}>
      {rank}
    </span>
  );
}

/* ------------------------------------------------------- the Big Win stamp */

/**
 * The rubber stamp that rides on every creator-facing mention of The Big Win
 * while it is not live. The words come from KEY_CONFIG.bigWin.stamp only; when
 * that is null this renders nothing, everywhere. `size`: lg = the first thing on
 * The Big Win screen, md = a card, sm = inline next to a link or a line.
 * `onDark` swaps to the lighter ink for black backgrounds.
 */
export function BigWinStamp({ size = "md", onDark, tilt, style }: { size?: "sm" | "md" | "lg"; onDark?: boolean; tilt?: number; style?: CSSProperties }) {
  const text = KEY_CONFIG.bigWin.stamp;
  if (!text) return null;
  return (
    <span className={`k-stamp k-stamp-${size}${onDark ? " k-stamp-dark" : ""}`} style={{ ...(tilt !== undefined ? { transform: `rotate(${tilt}deg)` } : {}), ...style }}>
      {size === "lg" && text.includes(". ") ? (
        <>
          {text.slice(0, text.indexOf(". ") + 1)} <br />
          {text.slice(text.indexOf(". ") + 2)}
        </>
      ) : (
        text
      )}
    </span>
  );
}

/* --------------------------------------------------------------- small bits */

/** A creator link (host/word/3) that, when it has to wrap, breaks after the host instead of mid-word. */
export function LinkText({ link }: { link: string }) {
  const cut = link.indexOf("/");
  if (cut < 0) return <>{link}</>;
  return (
    <>
      {link.slice(0, cut)}
      <wbr />
      {link.slice(cut)}
    </>
  );
}

export function Cap({ children, className = "", gold, style }: { children: ReactNode; className?: string; gold?: boolean; style?: CSSProperties }) {
  return (
    <span className={`k-cap ${gold ? "k-goldt" : ""} ${className}`} style={style}>
      {children}
    </span>
  );
}

/** Gold check badge. */
export function Chk({ label }: { label?: string }) {
  return (
    <span className="k-chk" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M2.5 6.2 5 8.6l4.5-5" />
      </svg>
    </span>
  );
}

export function Avatar({ handle, size = 32, gold, ring }: { handle: string | null; size?: number; gold?: boolean; ring?: string }) {
  return (
    <span
      className="k-av"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.37)), ...(gold ? { background: "#e6c780", color: "#1a1206" } : {}), ...(ring ? { boxShadow: `0 0 0 2px ${ring}` } : {}) }}
    >
      {initials(handle)}
    </span>
  );
}

export function Bar({ value, dark, label }: { value: number; dark?: boolean; label: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className={`k-bar ${dark ? "k-bar-dark" : ""}`}>
      <div className="k-gold k-fill" style={{ width: `${pct}%`, height: "100%", borderRadius: 9999 }} />
    </div>
  );
}

export function Notice({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" | "ok" }) {
  const bg = tone === "warn" ? "#f3e2d8" : tone === "ok" ? "#e3efe0" : "#ece6dc";
  return (
    <p role={tone === "warn" ? "alert" : "status"} className="rounded-[14px] px-4 py-3 text-[13px] leading-5" style={{ background: bg, color: "#3a342d", margin: 0 }}>
      {children}
    </p>
  );
}

const I = { width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true } as const;

export function BackLink({ href, label = "Back", light }: { href: string; label?: string; light?: boolean }) {
  return (
    <Link href={href} aria-label={label} className="k-plain flex items-center justify-center" style={{ width: 44, height: 44, marginLeft: -12, color: light ? "#f2e8d5" : "#1a1714" }}>
      <svg {...I}>
        <path d="M12.5 4 6.5 10l6 6" />
      </svg>
    </Link>
  );
}

export function InfoDot() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
      <circle cx="6" cy="6" r="5" />
      <path d="M6 5.2v3.2M6 3.4v.2" />
    </svg>
  );
}

/** 3-step progress strip used by onboarding (done = ink, current = gold, next = line). */
export function Steps({ step, of = 3 }: { step: number; of?: number }) {
  return (
    <div aria-hidden="true" className="grid gap-[6px]" style={{ gridTemplateColumns: `repeat(${of}, minmax(0, 1fr))` }}>
      {Array.from({ length: of }, (_, i) => i + 1).map((i) => (
        <div key={i} className={i === step ? "k-gold" : ""} style={{ height: 3, borderRadius: 3, background: i === step ? undefined : i < step ? "#1a1714" : "#b9ae9e" }} />
      ))}
    </div>
  );
}

/**
 * black → gold glow → greige, with the glow band starting `top` px down.
 * `stops` are the px positions of the five colour stops after `top`, for the
 * boards whose glow is wider than the default (Key Card, Share Key, Drop).
 */
export function heroGradient(top: number, stops?: [number, number, number, number, number]): string {
  const [a, b, c, d, e] = stops ?? [top + 52, top + 117, top + 169, top + 221, top + 273];
  return `linear-gradient(180deg,#000 0px,#060504 ${top}px,#3a2810 ${a}px,#a77d3a ${b}px,#cdb185 ${c}px,#d6ccbd ${d}px,#d9d2c7 ${e}px,#d9d2c7 100%)`;
}

/* ---------------------------------------------------------------------- nav */

const NAV = [
  { href: "/key", label: "Home", icon: <path d="M3 9 10 3l7 6v8H3z" /> },
  { href: "/key/army", label: "Army", icon: <path d="M3 17V9M8 17V5M13 17v-6M18 17V3" /> },
  { href: "/key/submit", label: "Submit a post", icon: <path d="M10 4v12M4 10h12" />, fab: true },
  { href: "/key/lounge", label: "Lounge", icon: <path d="M3 4h14v9H8l-4 3v-3H3z" /> },
  {
    href: "/key/card",
    label: "My Card",
    icon: (
      <>
        <rect x="2.5" y="5" width="15" height="10" rx="2" />
        <path d="M5 12h5" />
      </>
    ),
  },
];

export function KeyNav({ active, loungeNew = 0 }: { active?: string; loungeNew?: number }) {
  return (
    <nav aria-label="Main" className="k-nav sticky bottom-0 z-10 grid grid-cols-5" style={{ flexShrink: 0, background: "#0b0a09", padding: "8px 6px max(16px, env(safe-area-inset-bottom))" }}>
      {NAV.map((l) =>
        l.fab ? (
          <Link key={l.href} href={l.href} aria-label={l.label} aria-current={active === l.href ? "page" : undefined} className="k-plain flex items-center justify-center">
            <span className="k-gold flex items-center justify-center" style={{ width: 46, height: 46, borderRadius: 9999 }}>
              <svg {...I} strokeWidth={1.8}>
                {l.icon}
              </svg>
            </span>
          </Link>
        ) : (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active === l.href ? "page" : undefined}
            className="k-plain relative flex flex-col items-center"
            style={{ gap: 4, padding: "8px 0", color: active === l.href ? "#e6c780" : "#b3a998", fontSize: 11 }}
          >
            <svg {...I}>{l.icon}</svg>
            {l.label}
            {l.href === "/key/lounge" && loungeNew > 0 && active !== l.href && (
              <span aria-label={`${loungeNew} new`} style={{ position: "absolute", top: 4, right: 18, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 9999, background: "#e6c780", color: "#1a1206", fontSize: 9, fontWeight: 600, lineHeight: "16px", textAlign: "center" }}>
                {loungeNew > 99 ? "99+" : loungeNew}
              </span>
            )}
          </Link>
        ),
      )}
    </nav>
  );
}

/**
 * Mobile column used by every creator screen. `fixed` pins the column to the
 * screen instead of letting the page scroll (The Lounge: only the messages
 * scroll, the composer and the tab bar stay put).
 */
export function KeyShell({ children, active, nav = true, loungeNew = 0, background, fixed }: { children: ReactNode; active?: string; nav?: boolean; loungeNew?: number; background?: string; fixed?: boolean }) {
  const column = (
    <div className={`mx-auto flex w-full max-w-[430px] flex-col ${fixed ? "k-fixed" : "min-h-screen"}`} style={{ background: background ?? "#d9d2c7" }}>
      <div className={`flex flex-1 flex-col${fixed ? " min-h-0" : ""}`}>{children}</div>
      {nav && <KeyNav active={active} loungeNew={loungeNew} />}
    </div>
  );
  // The plain wrapper gives the app router an in-flow element to treat as the top of the page.
  return fixed ? <div>{column}</div> : column;
}
