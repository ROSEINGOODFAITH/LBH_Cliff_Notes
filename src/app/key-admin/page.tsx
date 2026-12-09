import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { RankMark } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { daysLeftInQuarter, parseQuarter, potRateLabel, previousQuarter, quarterOf } from "@/lib/key/bonus";
import { addDays, keyDay, keyDayTime, keyLongDate, ruleMonth, startOfKeyDay } from "@/lib/key/time";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney } from "@/lib/key/money";
import { adapterStatus } from "@/lib/key/adapters";
import { giftBoxCount, monthStart } from "@/lib/key/service";
import { bigWinAdmin, bonusPreview, commandCenter, topSellers } from "@/lib/key/payout-service";
import { loungeStats, pinnedPost } from "@/lib/key/lounge-service";
import { quarterAlertSentAt, quarterAlertStatus } from "@/lib/key/quarter-alert-service";
import { approveBonusAction, approvePayAllAction, clearTopupAction, sendTestAlertAction, setBonusAction } from "./actions";
import { Card, H2, KeyAdminShell, Stat, no4 } from "./admin-shell";

export const dynamic = "force-dynamic";

function Spark({ data }: { data: Array<{ day: string; bottles: number }> }) {
  if (data.length < 2) return null;
  const max = Math.max(1, ...data.map((d) => d.bottles));
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * 600},${70 - (d.bottles / max) * 60}`).join(" ");
  return (
    <svg viewBox="0 0 600 76" preserveAspectRatio="none" role="img" aria-label="Bottles Sold per day this month" style={{ display: "block", width: "100%", height: 120 }}>
      <defs>
        <linearGradient id="cc-spark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e6c780" stopOpacity=".28" />
          <stop offset="1" stopColor="#e6c780" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,76 ${pts} 600,76`} fill="url(#cc-spark)" />
      <polyline points={pts} fill="none" stroke="#e6c780" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const Live = ({ on, label }: { on: boolean; label: string }) => (
  <span style={{ fontSize: 12, color: on ? "#e6c780" : "#8f8576" }}>
    {label}: {on ? "live" : "mock"}
  </span>
);

/** Command Center: army stats, held sales, receipts, payouts, the quarterly bonus panel (the pot) and the Big Win ledger. */
export default async function CommandCenterPage({ searchParams }: { searchParams: Promise<{ period?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const now = new Date();
  const q = parseQuarter(sp.period ?? "") ?? quarterOf(now);
  const cur = quarterOf(now);
  const prev = previousQuarter(now);
  const shell = { active: "/key-admin", eyebrow: "Command Center", msg: sp.msg } as const;
  return (
    <KeyAdminShell {...shell} title={<>Command <span className="k-it">Center.</span></>} aside={<span className="a-mute" style={{ fontSize: 13 }}>{keyLongDate(now)} · Pacific</span>}>
      <Body q={q} cur={cur.label} prev={prev.label} />
    </KeyAdminShell>
  );
}

async function Body({ q, cur, prev }: { q: ReturnType<typeof quarterOf>; cur: string; prev: string }) {
  const now = new Date();
  const [cc, bonus, bw, top, lounge, pinned, boxes, alertSentAt] = await Promise.all([commandCenter(now), bonusPreview(q, now), bigWinAdmin(), topSellers(quarterOf(now)), loungeStats(now), pinnedPost(), giftBoxCount(), quarterAlertSentAt(q.label)]);
  const live = adapterStatus();
  const alert = quarterAlertStatus();
  const alertDay = keyDay(startOfKeyDay(addDays(q.lastDay, -1)));
  // The month total below is counted from the 1st in UTC (unchanged), so the label names that same month.
  const month = ruleMonth(monthStart(now));
  const approved = bonus.locked;
  const canApprove = !approved && bonus.timing.quarterOver;
  const rate = potRateLabel(bonus.rate);
  const minBottles = KEY_CONFIG.quarterlyBonus.minBottlesToShare;
  const flags = cc.held + cc.pendingReceipts + lounge.flagged;
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const s = bw.status;

  return (
    <>
      <section className="flex flex-col" style={{ gap: 8 }}>
        <span className="a-mute" style={{ fontSize: 14 }}>
          {KEY_CONFIG.terms.metric} · {month}
        </span>
        <div className="k-ser" style={{ fontSize: "clamp(56px, 7vw, 96px)", lineHeight: 1 }}>
          {cc.month.bottles.toLocaleString("en-US")}
        </div>
        <span style={{ fontSize: 14, color: "#d8c08a" }}>
          +{cc.week.bottles.toLocaleString("en-US")} this week · {cc.month.receiptBottles.toLocaleString("en-US")} Ulta receipts · {cc.month.linkBottles.toLocaleString("en-US")} link orders
        </span>
        <Spark data={cc.daily} />
      </section>

      <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24 }}>
        <Stat label="Members" value={cc.members.toLocaleString("en-US")} sub={`+${cc.joinedWeek} this week · ${cc.waiting.toLocaleString("en-US")} waiting`} />
        <Stat label="Ulta receipts" value={cc.month.receiptBottles.toLocaleString("en-US")} sub={`${cc.month.bottles ? Math.round((cc.month.receiptBottles / cc.month.bottles) * 100) : 0}% of ${KEY_CONFIG.terms.metric} · one receipt bottle = one bottle`} />
        <Stat label="Pay waiting on you" value={formatMoney(cc.payWaitingCents, { whole: true })} sub={`${cc.payWaitingMembers} ${cc.payWaitingMembers === 1 ? "member" : "members"} · nothing sends without you`} />
        <Stat
          label="Flags"
          value={flags}
          sub={
            <>
              <Link href="/key-admin/held">{cc.held} held sales</Link> · <Link href="/key-admin/receipts">{cc.pendingReceipts} receipts</Link> · <Link href="/key-admin/lounge?filter=flagged">{lounge.flagged} Lounge</Link>
            </>
          }
        />
      </section>

      {/* ---------------------------------------------- quarterly bonus panel (the pot) */}
      <section aria-label={`The pot (quarterly bonus), ${q.label}`} className="a-card flex flex-col" style={{ gap: 18, padding: "20px 22px" }}>
        <div className="flex flex-wrap items-center" style={{ gap: "20px 32px" }}>
          <div className="flex flex-col" style={{ gap: 4, flex: "1 1 220px" }}>
            <h2 className="k-ser k-goldt" style={{ fontSize: 30 }}>
              The pot · {q.label.replace("-", " ")}
            </h2>
            <span className="a-mute" style={{ fontSize: 12 }}>
              {KEY_CONFIG.terms.quarterlyBonus}. It builds itself: {rate} of army sales, plus any top-up you add. Split among the top {topN} sellers by {KEY_CONFIG.terms.metric} (a member needs at least {minBottles} {minBottles === 1 ? "bottle" : "bottles"} sold in the quarter) · paid {KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd} days after the quarter ends, only after you approve. Creators see the {rate} too, as what Laurel Bath House adds on top of their own earnings.
            </span>
            <div className="flex flex-wrap" style={{ gap: 6, paddingTop: 6 }}>
              {[prev, cur].map((p) => (
                <Link key={p} href={`/key-admin?period=${p}`} className="a-chip" aria-current={q.label === p ? "true" : undefined} style={{ height: 30 }}>
                  {p.replace("-", " ")}
                </Link>
              ))}
            </div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "18px 28px", flex: "3 1 520px", minWidth: 0 }}>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Army sales · {approved ? "final" : bonus.timing.quarterOver ? "quarter total" : "this quarter"}</div>
              <div className="k-ser" style={{ fontSize: 30, lineHeight: "34px" }}>{formatMoney(bonus.armyNetCents, { whole: true })}</div>
              <div className="a-dim" style={{ fontSize: 11 }}>credited sales, net of refunds · held sales not counted</div>
            </div>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>The pot</div>
              <div className="k-ser k-goldt" style={{ fontSize: 30, lineHeight: "34px" }}>{formatMoney(bonus.potCents, { whole: true })}</div>
              <div className="a-dim" style={{ fontSize: 11 }}>{approved ? "locked" : bonus.timing.quarterOver ? "final · what gets split" : "live · what creators see"}</div>
            </div>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Payout date</div>
              <div className="k-ser" style={{ fontSize: 30, lineHeight: "34px" }}>{keyDay(q.paysOn)}</div>
              <div className="a-dim" style={{ fontSize: 11 }}>{bonus.timing.quarterOver ? "quarter is over" : `ends ${keyDay(startOfKeyDay(q.lastDay))} at midnight Pacific · ${daysLeftInQuarter(now)} ${daysLeftInQuarter(now) === 1 ? "day" : "days"} left`}</div>
            </div>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Sellers sharing</div>
              <div className="k-ser" style={{ fontSize: 30, lineHeight: "34px" }}>{bonus.allocations.length}</div>
              <div className="a-dim" style={{ fontSize: 11 }}>
                {approved ? `the top ${topN} who sold a bottle` : `top ${topN} of ${bonus.eligibleCount.toLocaleString("en-US")} who sold a bottle`}
              </div>
            </div>
          </div>
        </div>
        {/* How the pot adds up, in plain words (David, Dec 8 2026): an old typed pot amount now counts as a
            top-up ON TOP of the slice of sales, so it sits on its own line with a one-tap "Clear top-up". */}
        <section id="cc-pot-sum" aria-label={`How the ${q.label} pot adds up`} className="flex flex-col" style={{ gap: 0, border: "1px solid #3a342d", borderRadius: 14, padding: "4px 16px" }}>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: 8, minHeight: 48 }}>
            <span style={{ fontSize: 14 }}>
              {rate} of army sales <span className="a-dim">({formatMoney(bonus.armyNetCents)} credited{approved ? ", locked" : ""})</span>
            </span>
            <b className="k-ser" style={{ fontSize: 22 }}>{formatMoney(bonus.salesCents)}</b>
          </div>
          <div className="flex flex-wrap items-center justify-between a-line" style={{ gap: 8, minHeight: 48, padding: "6px 0" }}>
            <span className="flex flex-wrap items-center" style={{ gap: "6px 12px", fontSize: 14 }}>
              + Top-up you added
              {!approved && bonus.topupCents > 0 && (
                <details id="cc-clear-topup">
                  <summary className="a-btn a-btn-warn a-btn-sm" style={{ listStyle: "none" }}>
                    Clear top-up
                  </summary>
                  <form action={clearTopupAction} className="flex flex-wrap items-center" style={{ gap: 8, paddingTop: 8 }}>
                    <input type="hidden" name="period" value={q.label} />
                    <input type="hidden" name="expectCents" value={bonus.topupCents} />
                    <input type="hidden" name="confirm" value="yes" />
                    <span className="a-warn" style={{ fontSize: 13 }}>
                      Clear the {formatMoney(bonus.topupCents)} top-up for {q.label.replace("-", " ")}? The pot becomes {formatMoney(bonus.salesCents)}.
                    </span>
                    <button type="submit" className="a-btn a-btn-warn a-btn-sm">
                      Yes, clear it
                    </button>
                  </form>
                </details>
              )}
            </span>
            <b className="k-ser" style={{ fontSize: 22 }}>{formatMoney(bonus.topupCents)}</b>
          </div>
          <div className="flex flex-wrap items-center justify-between a-line" style={{ gap: 8, minHeight: 48 }}>
            <b style={{ fontSize: 14 }}>= Total, the pot</b>
            <b className="k-ser k-goldt" style={{ fontSize: 26 }}>{formatMoney(bonus.potCents)}</b>
          </div>
        </section>
        <div className="flex flex-wrap items-end a-line" style={{ gap: 12, paddingTop: 16 }}>
          {!approved && (
            <form action={setBonusAction} className="flex flex-wrap items-end" style={{ gap: 10 }}>
              <input type="hidden" name="period" value={q.label} />
              <label className="a-label">
                Add a top-up ($) · optional
                <input className="a-input a-input-sm" style={{ width: 180 }} name="amount" inputMode="decimal" placeholder="0" defaultValue={bonus.topupCents > 0 ? (bonus.topupCents / 100).toFixed(0) : ""} required />
              </label>
              <button type="submit" className="a-btn a-btn-gold a-btn-lg">
                Save top-up
              </button>
            </form>
          )}
          <form action={approveBonusAction} style={{ marginLeft: "auto" }}>
            <input type="hidden" name="period" value={q.label} />
            <button type="submit" className="k-gold" disabled={!canApprove} style={{ height: 48, padding: "0 22px", border: 0, borderRadius: 9999, fontSize: 14, fontWeight: 600, cursor: canApprove ? "pointer" : "not-allowed", opacity: canApprove ? 1 : 0.45 }}>
              {approved ? "Approved" : "Approve payout"}
            </button>
          </form>
        </div>
        <div className="flex flex-wrap items-center" style={{ gap: "8px 12px" }}>
          <span className="a-dim" style={{ fontSize: 12, flex: "1 1 260px" }}>
            Quarter-end alert:{" "}
            {alertSentAt
              ? `emailed to you ${keyDayTime(alertSentAt)} Pacific.`
              : bonus.timing.quarterOver
                ? "not sent for this quarter."
                : alert.on
                  ? `you get an email the morning of ${alertDay}, the day before this quarter ends, with the pot, the top ${topN} and what is waiting on you.`
                  : `off (${alert.reason}). When on, you get an email the morning of ${alertDay}, the day before this quarter ends.`}
          </span>
          <form action={sendTestAlertAction}>
            <input type="hidden" name="period" value={q.label} />
            <button type="submit" className="a-btn a-btn-lg" disabled={!alert.canSend} title={alert.canSend ? "Emails today's numbers to you, marked TEST" : `Off: ${alert.reason}`} style={alert.canSend ? undefined : { opacity: 0.45, cursor: "not-allowed" }}>
              Send me a test alert
            </button>
          </form>
        </div>
        <span className="a-dim" style={{ fontSize: 12 }}>
          {approved
            ? bonus.allocations.length
              ? `Approved by ${bonus.pool?.approvedBy ?? "you"}. The pot is locked at ${formatMoney(bonus.potCents)}. The ${bonus.allocations.length} bonus payouts join the payout batch from ${keyDay(q.paysOn)} and still wait for "Approve & pay all".`
              : `Approved by ${bonus.pool?.approvedBy ?? "you"}. Nobody sold a bottle that quarter, so nothing is paid and the pot does not carry over.`
            : bonus.timing.quarterOver
              ? bonus.allocations.length
                ? "The quarter is over. Approving locks the pot and the split below, and queues the bonus payouts. Nothing is sent until “Approve & pay all”."
                : "The quarter is over and nobody sold a bottle. Approving closes it with nothing paid; the pot does not carry over."
              : `The pot = ${rate} of ${formatMoney(bonus.armyNetCents)} (${formatMoney(bonus.salesCents)}) + top-up ${formatMoney(bonus.topupCents)} = ${formatMoney(bonus.potCents)}. You can approve once the quarter is over. The split below is the live standing.`}
        </span>
        {bonus.allocations.length > 0 ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: 520 }}>
              <caption className="k-sr">Who shares the pot for {q.label}: the top {topN} sellers with at least {minBottles} bottle sold</caption>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Member</th>
                  <th className="a-num">Bottles</th>
                  <th className="a-num">Share of top {topN}</th>
                  <th className="a-num">{approved ? "Bonus" : bonus.timing.quarterOver ? "Final share" : "Share today"}</th>
                </tr>
              </thead>
              <tbody>
                {bonus.allocations.map((a) => (
                  <tr key={a.memberId}>
                    <td style={{ width: 60, lineHeight: 0, verticalAlign: "middle" }}><RankMark rank={a.rank} dark /></td>
                    <td>{no4(a.memberNo)} · {a.handle}</td>
                    <td className="a-num">{a.bottles.toLocaleString("en-US")}</td>
                    <td className="a-num a-gold">{pctLabel(a.share, 1)}</td>
                    <td className="a-num">{formatMoney(a.cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <span className="a-mute" style={{ fontSize: 13 }}>Nobody has sold a bottle {approved || bonus.timing.quarterOver ? "in this quarter" : "this quarter yet"}. Only members with a sale can share the pot.</span>
        )}
      </section>

      <div className="flex flex-wrap" style={{ gap: 24 }}>
        {/* ------------------------------------------------ Big Win ledger */}
        <Card title="The Big Win" sub={`${s.unlocked ? "Unlocked" : "Locked"} · unlocks at ${s.unlockBottles.toLocaleString("en-US")} army bottles · cap ${pctLabel(KEY_CONFIG.bigWin.hardCapPct)} [placeholder]`} style={{ flex: "999 1 480px" }}>
          <div className="grid a-line" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, paddingTop: 12 }}>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Army bottles · lifetime</div>
              <div className="k-ser" style={{ fontSize: 30 }}>{bw.totalBottles.toLocaleString("en-US")}</div>
            </div>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Members sharing</div>
              <div className="k-ser" style={{ fontSize: 30 }}>{bw.membersSharing.toLocaleString("en-US")}</div>
            </div>
            <div>
              <div className="a-mute" style={{ fontSize: 12 }}>Army share of a sale · now</div>
              <div className="k-ser" style={{ fontSize: 30 }}>{s.unlocked ? pctLabel(s.armySharePct) : "0%"}</div>
            </div>
          </div>
          <div role="progressbar" aria-label="Army bottles toward unlocking The Big Win" aria-valuemin={0} aria-valuemax={s.unlockBottles} aria-valuenow={Math.min(bw.totalBottles, s.unlockBottles)} style={{ height: 8, borderRadius: 9999, background: "#2a2622", overflow: "hidden" }}>
            <div className="k-gold" style={{ width: `${(s.progress * 100).toFixed(1)}%`, height: "100%", borderRadius: 9999 }} />
          </div>
          <div className="flex flex-wrap justify-between" style={{ fontSize: 13, gap: 8 }}>
            <span className="k-goldt" style={{ fontWeight: 600 }}>{s.unlocked ? "Unlocked" : `Locked · ${s.bottlesToUnlock.toLocaleString("en-US")} to unlock`}</span>
            <span className="a-mute">
              Ladder: {KEY_CONFIG.bigWin.ladder.map((r) => `${(r.bottles / 1000).toLocaleString("en-US")}k → ${pctLabel(r.pct)}`).join(" · ")}
              {s.next && s.bottlesToNext ? ` · next rung in ${s.bottlesToNext.toLocaleString("en-US")}` : ""}
            </span>
          </div>
          <table>
            <caption className="a-mute" style={{ textAlign: "left", fontSize: 12, paddingBottom: 6 }}>Ledger · lifetime {KEY_CONFIG.terms.metric} · share of army bottles</caption>
            <tbody>
              {bw.rows.slice(0, 12).map((r) => (
                <tr key={r.memberId}>
                  <td>{no4(r.memberNo)} · {r.handle}</td>
                  <td className="a-num">{r.bottles.toLocaleString("en-US")}</td>
                  <td className="a-num a-gold" style={{ fontSize: 12 }}>{pctLabel(r.share, 1)}</td>
                </tr>
              ))}
              {!bw.rows.length && (
                <tr><td className="a-mute">No bottles yet.</td></tr>
              )}
            </tbody>
          </table>
          <div className="a-dim" style={{ fontSize: 11 }}>
            Display and ledger only — nothing here ever pays automatically. Not stock. Pays in cash only if Laurel Bath House is sold, in whole or in part. The army&apos;s share grows as the army sells, never more than {pctLabel(KEY_CONFIG.bigWin.hardCapPct)} of the sale. Split by each member&apos;s share of army {KEY_CONFIG.terms.metric}. Creators never see these percentages.
          </div>
        </Card>

        <div className="flex flex-col" style={{ flex: "1 1 320px", gap: 24, minWidth: 0 }}>
          <Card>
            <div className="flex items-baseline justify-between">
              <span className="a-mute" style={{ fontSize: 13 }}>The Lounge · this week</span>
              <Link href="/key-admin/lounge" style={{ fontSize: 13 }}>Open →</Link>
            </div>
            <div className="grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
              {[[lounge.postsWeek, "posts"], [lounge.activeWeek, "active members"], [lounge.photosWeek, "photos"]].map(([v, l]) => (
                <div key={String(l)}>
                  <div className="k-ser" style={{ fontSize: 32 }}>{Number(v).toLocaleString("en-US")}</div>
                  <div className="a-mute" style={{ fontSize: 12 }}>{l}</div>
                </div>
              ))}
            </div>
            <div className="a-line" style={{ paddingTop: 10, fontSize: 13, lineHeight: "19px", color: "#cfc5b4" }}>
              Pinned: <b style={{ color: "#f2e8d5" }}>{pinned ? pinned.body.slice(0, 80) : "nothing pinned"}</b>
            </div>
            <Link href="/key-admin/lounge" className="a-btn a-btn-lg" style={{ alignSelf: "flex-start", color: "#f2e8d5", borderColor: "#5a5148" }}>Post to the army</Link>
          </Card>
          <Card>
            <div className="flex items-baseline justify-between">
              <span className="a-mute" style={{ fontSize: 13 }}>Top 5 · this quarter</span>
              <Link href="/key/army" style={{ fontSize: 13 }}>Full board →</Link>
            </div>
            <table>
              <caption className="k-sr">Top 5 members by Bottles Sold this quarter</caption>
              <tbody>
                {top.map((r) => (
                  <tr key={r.memberId}>
                    <td style={{ width: 50, lineHeight: 0, verticalAlign: "middle" }}><RankMark rank={r.rank} dark /></td>
                    <td>{r.handle}</td>
                    <td className="a-num">{r.bottles.toLocaleString("en-US")}</td>
                  </tr>
                ))}
                {!top.length && <tr><td className="a-mute">No sales yet this quarter.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
      </div>

      <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
        {[
          ["/key-admin/held", "Held sales", cc.held, "Code-only orders flagged as a possible leak"],
          ["/key-admin/receipts", "Receipts to review", cc.pendingReceipts, "Ulta receipts waiting on you"],
          ["/key-admin/gift-boxes", "Ship list", boxes, "Scents and VIP boxes waiting to go out"],
          ["/key-admin/waitlist", "Waitlist", cc.waiting, "Creators asking for a Key"],
        ].map(([href, label, v, sub]) => (
          <Link key={String(href)} href={String(href)} className="a-card k-plain flex flex-col" style={{ gap: 4, color: "#f2e8d5" }}>
            <span className="a-mute" style={{ fontSize: 13 }}>{label}</span>
            <span className="k-ser" style={{ fontSize: 40, lineHeight: "40px" }}>{Number(v).toLocaleString("en-US")}</span>
            <span className="a-dim" style={{ fontSize: 12 }}>{sub}</span>
          </Link>
        ))}
      </section>

      <section className="a-card flex flex-wrap items-center justify-between" style={{ gap: 16, padding: "20px 22px" }}>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <span className="a-mute" style={{ fontSize: 13 }}>Batch payout · needs your sign-off</span>
          <span style={{ fontSize: 18 }}>
            <b>
              {cc.payWaitingMembers} {cc.payWaitingMembers === 1 ? "member" : "members"} · {formatMoney(cc.payWaitingCents)}
            </b>{" "}
            · {cc.preview.filter((r) => r.method !== "store_credit").length} cash, {cc.preview.filter((r) => r.method === "store_credit").length} store credit (+{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)}) · {cc.held} held
          </span>
          <span className="a-dim" style={{ fontSize: 12 }}>
            {live.payouts ? "Live payouts are ON: approving sends money through PayPal / Shopify." : "Live payouts are off: approving records every item as “ready — pay by hand”."}
          </span>
        </div>
        <div className="flex flex-wrap" style={{ gap: 10 }}>
          <Link href="/key-admin/payouts" className="a-btn" style={{ height: 52, padding: "0 22px", fontSize: 14, color: "#f2e8d5", borderColor: "#5a5148" }}>Review the batch</Link>
          <form action={approvePayAllAction}>
            <button type="submit" className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto" }} disabled={!cc.payWaitingMembers}>Approve &amp; pay all</button>
          </form>
        </div>
      </section>

      <section className="flex flex-col" style={{ gap: 8 }}>
        <H2 sub={<>Set env vars to switch an adapter from mock to live — see KEY_SETUP.md · <Link href="/key-admin/shopify">Check Shopify →</Link></>}>What&apos;s <span className="k-it">live</span></H2>
        <div className="flex flex-wrap" style={{ gap: "6px 20px" }}>
          <Live on={live.webhook} label="Shopify webhook" />
          <Live on={live.shopify} label="Shopify codes / draft orders / store credit" />
          <Live on={live.payouts} label="PayPal + Venmo payouts" />
          <Live on={live.ocr} label="Receipt reader" />
          <Live on={live.tiktokAdCheck} label="TikTok #ad check" />
          <Live on={live.instagramAdCheck} label="Instagram #ad check" />
          <Live on={live.storage} label="Photo storage" />
          <Live on={live.email} label="Approval email" />
          <Live on={live.clerkInvite} label="No-code sign-up link" />
          <span style={{ fontSize: 12, color: alert.on ? "#e6c780" : "#8f8576" }}>
            Quarter-end alert: {alert.on ? "on" : `off (${alert.reason})`}
          </span>
        </div>
        <span className="a-dim" style={{ fontSize: 12 }}>Every number on creator screens comes from src/lib/key/config.ts and is a placeholder until you sign off.</span>
      </section>
    </>
  );
}
