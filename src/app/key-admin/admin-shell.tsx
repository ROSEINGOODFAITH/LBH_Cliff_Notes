import { keyIsoDay } from "@/lib/key/time";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { GoldKey } from "@/components/key/key-ui";
import { backroomCounts } from "./counts";

/** Every Back Room page (kept for reference and old links): the five tabs below group these. */
export const ADMIN_TABS = [
  { href: "/key-admin", label: "Home" },
  { href: "/key-admin/posts", label: "Videos" },
  { href: "/key-admin/waitlist", label: "Join requests" },
  { href: "/key-admin/receipts", label: "Receipts" },
  { href: "/key-admin/held", label: "Held sales" },
  { href: "/key-admin/payouts", label: "Payouts" },
  { href: "/key-admin/refunds", label: "Refunds" },
  { href: "/key-admin/members", label: "Members" },
  { href: "/key-admin/endcap-pass", label: "Endcap passes" },
  { href: "/key-admin/codes", label: "Codes" },
  { href: "/key-admin/more", label: "More" },
  { href: "/key-admin/numbers", label: "Numbers & the pot" },
  { href: "/key-admin/drops", label: "Drop Builder" },
  { href: "/key-admin/lounge", label: "The Lounge" },
  { href: "/key-admin/gift-boxes", label: "Ship list" },
  { href: "/key-admin/shopify", label: "Shopify" },
  { href: "/key-admin/setup", label: "Setup" },
];

type GroupId = "home" | "review" | "pay" | "people" | "more";
const REVIEW = ["/key-admin/posts", "/key-admin/waitlist", "/key-admin/receipts", "/key-admin/held"];
const PAY = ["/key-admin/payouts", "/key-admin/refunds"];
const PEOPLE = ["/key-admin/members", "/key-admin/endcap-pass", "/key-admin/codes"];
const groupOf = (href: string): GroupId => (href === "/key-admin" ? "home" : REVIEW.includes(href) ? "review" : PAY.includes(href) ? "pay" : PEOPLE.includes(href) ? "people" : "more");

const ICONS: Record<GroupId, ReactNode> = {
  home: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  review: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.8 2.8L16.5 9.5" />
    </>
  ),
  pay: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 5.2a3.5 3.5 0 0 1 0 6.6M18.5 14.9c1.7.8 2.7 2.5 3 5.1" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </>
  ),
};

function Icon({ id }: { id: GroupId }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[id]}
    </svg>
  );
}

const Badge = ({ n }: { n: number }) => (n > 0 ? <span className="b-badge">{n > 99 ? "99+" : n}</span> : null);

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
  const c = await backroomCounts();
  const group = groupOf(active);
  const count: Record<string, number> = { "/key-admin/posts": c.videos + c.inviteBonuses, "/key-admin/waitlist": c.joins, "/key-admin/receipts": c.receipts, "/key-admin/held": c.held, ...badges };
  const reviewTotal = REVIEW.reduce((s, h) => s + (count[h] ?? 0), 0);
  // Review opens on the first list that has something waiting.
  const reviewHref = REVIEW.find((h) => (count[h] ?? 0) > 0) ?? REVIEW[0];
  const tabs: Array<{ id: GroupId; href: string; label: string; n: number }> = [
    { id: "home", href: "/key-admin", label: "Home", n: 0 },
    { id: "review", href: reviewHref, label: "Review", n: reviewTotal },
    { id: "pay", href: "/key-admin/payouts", label: "Pay", n: c.payReady },
    { id: "people", href: "/key-admin/members", label: "People", n: 0 },
    { id: "more", href: "/key-admin/more", label: "More", n: 0 },
  ];
  const subs =
    group === "review"
      ? [
          { href: "/key-admin/posts", label: "Videos" },
          { href: "/key-admin/waitlist", label: "Joining" },
          { href: "/key-admin/receipts", label: "Receipts" },
          { href: "/key-admin/held", label: "Held" },
        ]
      : group === "pay"
        ? [
            { href: "/key-admin/payouts", label: "Creators" },
            { href: "/key-admin/refunds", label: "Refunds" },
          ]
        : group === "people"
        ? [
            { href: "/key-admin/members", label: "Members" },
            { href: "/key-admin/endcap-pass", label: "Passes" },
            { href: "/key-admin/codes", label: "Codes" },
          ]
        : [];
  return (
    <div className="b-shell">
      <nav aria-label="Back Room" className="b-nav">
        <Link href="/key-admin" className="b-brand" aria-label="Back Room home">
          <GoldKey width={52} id="adm" decorative />
          <span className="k-cap k-goldt">Back Room</span>
        </Link>
        {tabs.map((t) => (
          <Link key={t.id} href={t.href} className="b-tab" aria-current={group === t.id ? "page" : undefined}>
            <Icon id={t.id} />
            <span>{t.label}</span>
            <Badge n={t.n} />
          </Link>
        ))}
      </nav>
      <main className="b-main">
        <header className="flex flex-col" style={{ gap: 12 }}>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
            {group === "more" && active !== "/key-admin/more" ? (
              <Link href="/key-admin/more" className="b-back">
                ‹ More
              </Link>
            ) : (
              <span className="k-cap k-goldt">Back Room · {eyebrow}</span>
            )}
            {aside}
          </div>
          <h1 className="k-ser b-title">{title}</h1>
          {subs.length > 0 && (
            <nav aria-label={group === "review" ? "Review lists" : group === "pay" ? "Who to pay" : "People pages"} className="b-subs b-seg">
              {subs.map((t) => (
                <Link key={t.href} href={t.href} className="a-chip" aria-current={active === t.href ? "true" : undefined}>
                  {t.label}
                  {count[t.href] ? <span className="b-subcount">{count[t.href]}</span> : null}
                </Link>
              ))}
            </nav>
          )}
        </header>
        {msg && (
          <div role="status" className="b-msg">
            {msg}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

/** A short "how this works" note, closed until tapped: keeps the rules one tap away instead of on top of every page. */
export function Info({ children, label = "How this works" }: { children: ReactNode; label?: string }) {
  return (
    <details className="b-info">
      <summary>
        <span aria-hidden="true" className="b-info-i">i</span>
        {label}
      </summary>
      <div className="b-info-body">{children}</div>
    </details>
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
            <h2 className="k-ser k-goldt" style={{ fontSize: 26 }}>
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
      <h2 className="k-ser" style={{ fontSize: 26 }}>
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
