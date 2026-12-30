import { keyIsoDay } from "@/lib/key/time";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { GoldKey } from "@/components/key/key-ui";

export const ADMIN_TABS = [
  { href: "/key-admin", label: "Command Center" },
  { href: "/key-admin/held", label: "Held sales" },
  { href: "/key-admin/receipts", label: "Receipts" },
  { href: "/key-admin/payouts", label: "Payouts" },
  { href: "/key-admin/refunds", label: "Refunds" },
  { href: "/key-admin/drops", label: "Drop Builder" },
  { href: "/key-admin/lounge", label: "The Lounge" },
  { href: "/key-admin/gift-boxes", label: "Ship list" },
  { href: "/key-admin/codes", label: "Codes" },
  { href: "/key-admin/posts", label: "Posts" },
  { href: "/key-admin/endcap-pass", label: "Endcap passes" },
  { href: "/key-admin/members", label: "Members & Keys" },
  { href: "/key-admin/waitlist", label: "Waitlist" },
  { href: "/key-admin/shopify", label: "Shopify" },
];

/** Back Room chrome. Every admin page awaits this first, so the team allowlist gates before any data loads. */
export async function KeyAdminShell({
  active,
  children,
  msg,
  eyebrow,
  title,
  aside,
  badges = {},
}: {
  active: string;
  children: ReactNode;
  msg?: string | null;
  eyebrow: string;
  title: ReactNode;
  aside?: ReactNode;
  badges?: Record<string, number>;
}) {
  await requireTeamMember();
  return (
    <div className="flex flex-col" style={{ minHeight: "100vh", padding: "32px clamp(16px, 3vw, 48px) 48px", gap: 28 }}>
      <header className="flex flex-col" style={{ gap: 14 }}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 16 }}>
          <div className="flex items-center" style={{ gap: 14 }}>
            <div style={{ filter: "drop-shadow(0 0 14px rgba(255,212,130,.5))", lineHeight: 0 }}>
              <GoldKey width={84} id="adm" decorative />
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <span className="k-cap k-goldt">Back Room · David only</span>
              <span className="a-mute" style={{ fontSize: 14 }}>
                Laurel Bath House · {eyebrow}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center" style={{ gap: 16 }}>
            {aside}
            <Link href="/creators" className="a-btn a-btn-lg">
              ← CLIFF NOTES
            </Link>
          </div>
        </div>
        <nav aria-label="Back Room" className="flex flex-wrap" style={{ gap: 6 }}>
          {ADMIN_TABS.map((t) => (
            <Link key={t.href} href={t.href} className="a-chip" aria-current={active === t.href ? "true" : undefined}>
              {t.label}
              {badges[t.href] ? <span style={{ marginLeft: 6, color: active === t.href ? "#1a1206" : "#f0a58f", fontWeight: 600 }}>· {badges[t.href]}</span> : null}
            </Link>
          ))}
        </nav>
        <h1 className="k-ser" style={{ fontSize: "clamp(40px, 5vw, 68px)", lineHeight: 1 }}>
          {title}
        </h1>
      </header>
      {msg && (
        <div role="status" className="a-card" style={{ padding: "12px 18px", fontSize: 14, borderRadius: 14 }}>
          {msg}
        </div>
      )}
      {children}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-col a-line" style={{ gap: 4, paddingTop: 14 }}>
      <span className="a-mute" style={{ fontSize: 13 }}>
        {label}
      </span>
      <span className="k-ser" style={{ fontSize: 40, lineHeight: "40px" }}>
        {value}
      </span>
      {sub && (
        <span className="a-dim" style={{ fontSize: 12 }}>
          {sub}
        </span>
      )}
    </div>
  );
}

export function Card({ children, title, sub, style }: { children: ReactNode; title?: ReactNode; sub?: ReactNode; style?: React.CSSProperties }) {
  return (
    <section className="a-card flex flex-col" style={{ gap: 14, minWidth: 0, ...style }}>
      {(title || sub) && (
        <div className="flex flex-wrap items-baseline justify-between" style={{ gap: 10 }}>
          {title && (
            <h2 className="k-ser k-goldt" style={{ fontSize: 30 }}>
              {title}
            </h2>
          )}
          {sub && (
            <span className="a-mute" style={{ fontSize: 12 }}>
              {sub}
            </span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export function H2({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between" style={{ gap: 10 }}>
      <h2 className="k-ser" style={{ fontSize: 30 }}>
        {children}
      </h2>
      {sub && (
        <span className="a-mute" style={{ fontSize: 12 }}>
          {sub}
        </span>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="a-mute" style={{ fontSize: 14, padding: "8px 0" }}>
      {children}
    </p>
  );
}

/** A date in a Back Room table: "2026-12-06", Pacific. */
export const day = (d: Date | null | undefined) => (d ? keyIsoDay(d) : "—");
export const no4 = (n: number) => `No. ${String(n).padStart(4, "0")}`;
