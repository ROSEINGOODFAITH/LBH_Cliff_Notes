import Link from "next/link";
import type { ReactNode } from "react";

/** Brushed-gold key (the brand mark). `label` prints on the bow. */
export function GoldKey({ width = 220, label = "MEMBER", no, id = "gk" }: { width?: number; label?: string; no?: string | number; id?: string }) {
  const h = Math.round((width * 150) / 420);
  return (
    <svg width={width} height={h} viewBox="0 0 420 150" role="img" aria-label={`Gold key${no ? `, member number ${no}` : ""}`}>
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
      <circle cx="75" cy="70" r="62" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth="1" />
      <circle cx="75" cy="70" r="48" fill={`url(#${id}-d)`} stroke="rgba(255,244,214,.55)" strokeWidth="1.2" />
      <circle cx="75" cy="70" r="41" fill="none" stroke="#7d5e26" strokeWidth=".8" strokeDasharray="1.5 3" />
      <text x="75" y="62" textAnchor="middle" fontFamily="Geist Mono, monospace" fontSize="7.5" letterSpacing="2.5" fill="#4a3510">
        {label}
      </text>
      {no !== undefined && (
        <text x="75" y="86" textAnchor="middle" fontFamily="Instrument Serif, Georgia, serif" fontSize="24" fill="#2a1e08">
          {String(no).padStart(4, "0")}
        </text>
      )}
      <rect x="134" y="51" width="16" height="38" rx="3" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
      <rect x="148" y="60" width="222" height="20" rx="4" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
      <rect x="150" y="61.5" width="218" height="2" rx="1" fill="rgba(255,248,226,.6)" />
      <path d="M318 78h52v44h-12v-12h-10v12h-10v-20h-10v14h-10z" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
      <rect x="366" y="53" width="10" height="34" rx="3" fill={`url(#${id}-g)`} stroke="#7d5e26" strokeWidth=".8" />
    </svg>
  );
}

const RANK = [
  { fill: "#e2c47c", stroke: "#7d5e26", name: "Gold" },
  { fill: "#dcdcdc", stroke: "#6f6f6f", name: "Silver" },
  { fill: "#b08a40", stroke: "#5e4518", name: "Brass" },
];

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

export function Cap({ children, className = "", gold }: { children: ReactNode; className?: string; gold?: boolean }) {
  return <span className={`k-cap ${gold ? "k-goldt" : ""} ${className}`}>{children}</span>;
}

export function Bar({ value, dark, label }: { value: number; dark?: boolean; label: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className={`k-bar ${dark ? "k-bar-dark" : ""}`}>
      <div className="k-gold k-fill" style={{ width: `${pct}%`, height: "100%", borderRadius: 9999 }} />
    </div>
  );
}

const NAV = [
  { href: "/key", label: "Home" },
  { href: "/key/submit", label: "Submit" },
  { href: "/key/army", label: "Army" },
  { href: "/key/share", label: "Share Key" },
  { href: "/key/card", label: "My Card" },
];

/** Mobile column used by every creator screen. */
export function KeyShell({ children, active, nav = true }: { children: ReactNode; active?: string; nav?: boolean }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[430px] flex-col">
      <div className="flex-1">{children}</div>
      {nav && (
        <nav aria-label="The Key" className="sticky bottom-0 z-10 grid grid-cols-5 border-t" style={{ background: "#141210", borderColor: "#2a2622" }}>
          {NAV.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              className="k-cap flex h-14 items-center justify-center text-center"
              style={{ color: active === l.href ? "#e6c780" : "#8f8576", letterSpacing: ".1em", fontSize: 9 }}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

export function TopBar({ right }: { right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="k-cap" style={{ color: "#b3a998" }}>
        Laurel Bath House
      </span>
      {right}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl px-4 py-3 text-[13px] leading-5" style={{ background: "#ece6dc", color: "#3a342d" }}>
      {children}
    </p>
  );
}
