import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { previousQuarter } from "@/lib/key/bonus";
import { keyLongDate, keyMonth } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";
import { giftBoxCount } from "@/lib/key/service";
import { bonusPreview, commandCenter } from "@/lib/key/payout-service";
import { loungeStats } from "@/lib/key/lounge-service";
import { refundBoard } from "@/lib/key/refund-service";
import { backroomCounts } from "./counts";
import { KeyAdminShell } from "./admin-shell";

export const dynamic = "force-dynamic";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type Todo = { href: string; n: ReactNode; money?: boolean; title: string; sub: string; urgent?: boolean };

const Chevron = () => (
  <svg className="b-chev" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 5 7 7-7 7" />
  </svg>
);

/**
 * Back Room home: what needs the owner, most urgent first, then a few numbers for the week.
 * The pot, the Big Win and the charts live on More → Numbers & the pot (/key-admin/numbers).
 */
export default async function BackRoomHome({ searchParams }: { searchParams: Promise<{ period?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  // The pot's buttons (top-up, approve, test alert) come back to /key-admin?period=…: the pot lives on the Numbers page now.
  if (sp.period) redirect(`/key-admin/numbers?period=${encodeURIComponent(sp.period)}${sp.msg ? `&msg=${encodeURIComponent(sp.msg)}` : ""}`);
  const now = new Date();
  return (
    <KeyAdminShell active="/key-admin" eyebrow={keyLongDate(now)} msg={sp.msg} title={<>Needs <span className="k-it">you.</span></>}>
      <Body now={now} />
    </KeyAdminShell>
  );
}

async function Body({ now }: { now: Date }) {
  const prev = previousQuarter(now);
  const [c, cc, lounge, boxes, lastPot, refunds] = await Promise.all([backroomCounts(), commandCenter(now), loungeStats(now).catch(() => ({ flagged: 0 })), giftBoxCount().catch(() => 0), bonusPreview(prev, now).catch(() => null), refundBoard().catch(() => null)]);
  // The Pacific month (from midnight on the 1st in Los Angeles), so the label names that month.
  const month = keyMonth(cc.monthFrom);
  const potWaiting = lastPot && lastPot.timing.quarterOver && !lastPot.locked && lastPot.allocations.length > 0 ? lastPot : null;

  const todos: Todo[] = [];
  if (c.videos) todos.push({ href: "/key-admin/posts", n: c.videos, title: `${plural(c.videos, "video", "videos")} to review`, sub: "In-store videos waiting for your yes or no", urgent: true });
  if (c.joins) todos.push({ href: "/key-admin/waitlist", n: c.joins, title: `${plural(c.joins, "person", "people")} waiting to join`, sub: "Approve them or send the trial" });
  if (c.payReady) todos.push({ href: "/key-admin/payouts", n: formatMoney(c.payReadyCents, { whole: true }), money: true, title: "ready to pay", sub: `${c.payReady} ${plural(c.payReady, "creator", "creators")}${c.payNoInfo ? ` · ${c.payNoInfo} more waiting on payout info` : ""}` });
  else if (c.payNoInfo) todos.push({ href: "/key-admin/payouts", n: c.payNoInfo, title: `${plural(c.payNoInfo, "creator", "creators")} waiting on payout info`, sub: `${formatMoney(c.payNoInfoCents, { whole: true })} can't go out until it's set` });
  const stuck = refunds ? refunds.inFlight.filter((r) => r.status === "check").length + refunds.problems.length : 0;
  if (stuck) todos.push({ href: "/key-admin/refunds", n: stuck, title: `${plural(stuck, "refund", "refunds")} to look at`, sub: "Did not go through, or needs a check in PayPal", urgent: true });
  if (refunds?.ready.length) todos.push({ href: "/key-admin/refunds", n: formatMoney(refunds.readyCents, { whole: refunds.readyCents % 100 === 0 }), money: true, title: "refunds ready to pay", sub: `${refunds.ready.length} end cap ${plural(refunds.ready.length, "customer", "customers")}, PayPal and Venmo together` });
  if (c.receipts) todos.push({ href: "/key-admin/receipts", n: c.receipts, title: `${plural(c.receipts, "receipt", "receipts")} to check`, sub: "Ulta receipts that need a look" });
  if (c.held) todos.push({ href: "/key-admin/held", n: c.held, title: `held ${plural(c.held, "sale", "sales")}`, sub: "Possible leaked code. Count it or not" });
  if (c.inviteBonuses) todos.push({ href: "/key-admin/posts#invite-bonuses", n: c.inviteBonuses, title: `invite ${plural(c.inviteBonuses, "bonus", "bonuses")} to check`, sub: "A creator they invited made a first sale" });
  if (potWaiting) todos.push({ href: `/key-admin/numbers?period=${prev.label}`, n: formatMoney(potWaiting.potCents, { whole: true }), money: true, title: `${prev.label.replace("-", " ")} pot to approve`, sub: `Split between ${potWaiting.allocations.length} top ${plural(potWaiting.allocations.length, "seller", "sellers")}` });
  if (lounge.flagged) todos.push({ href: "/key-admin/lounge?filter=flagged", n: lounge.flagged, title: `flagged Lounge ${plural(lounge.flagged, "post", "posts")}`, sub: "Reported by a creator" });
  if (boxes) todos.push({ href: "/key-admin/gift-boxes", n: boxes, title: `${plural(boxes, "box", "boxes")} to ship`, sub: "Scents and VIP boxes waiting to go out" });

  return (
    <>
      {todos.length ? (
        <ul className="b-list" aria-label="Needs you">
          {todos.map((t) => (
            <li key={`${t.href} ${t.title}`}>
              <Link href={t.href} className={t.urgent ? "b-todo b-urgent" : "b-todo"}>
                <span className={t.money ? "k-ser b-todo-n b-money" : "k-ser b-todo-n"}>{t.n}</span>
                <span style={{ minWidth: 0 }}>
                  <span className="b-todo-t">{t.title}</span>
                  <span className="b-todo-s">{t.sub}</span>
                </span>
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="b-calm" role="status">
          <svg viewBox="0 0 48 48" width="48" height="48" fill="none" stroke="#e6c780" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="24" cy="24" r="20" />
            <path d="m15 25 6 6 12-13" />
          </svg>
          <span className="k-ser" style={{ fontSize: 32, lineHeight: "36px" }}>You&apos;re all caught up</span>
          <span className="a-mute" style={{ fontSize: 15 }}>Nothing is waiting on you.</span>
        </div>
      )}

      <section className="flex flex-col" style={{ gap: 12 }} aria-label="This week">
        <h2 className="b-h">
          This week
          <Link href="/key-admin/numbers" style={{ fontSize: 13, fontWeight: 500, letterSpacing: 0, textTransform: "none" }}>
            All numbers ›
          </Link>
        </h2>
        <div className="b-nums">
          <div className="b-num">
            <b>{cc.joinedWeek.toLocaleString("en-US")}</b>
            <span>new {plural(cc.joinedWeek, "member", "members")}</span>
          </div>
          <div className="b-num">
            <b>{cc.week.bottles.toLocaleString("en-US")}</b>
            <span>bottles sold</span>
          </div>
          <div className="b-num">
            <b>{formatMoney(cc.week.netCents, { whole: true })}</b>
            <span>sales through creators</span>
          </div>
          <div className="b-num">
            <b>{cc.month.bottles.toLocaleString("en-US")}</b>
            <span>bottles in {month}</span>
          </div>
        </div>
      </section>
    </>
  );
}
