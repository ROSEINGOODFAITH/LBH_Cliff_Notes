import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { SubmitOnce } from "@/components/key/key-client";
import { payoutsLive } from "@/lib/key/adapters";
import { batchNeedsCheck, refundBoard, type KeyRefund, type KeyRefundBatch } from "@/lib/key/refund-service";
import { peopleCount, refundDestination, refundMoney, refundWaitingFor, REFUND_COLUMNS, sharedDestinations } from "@/lib/key/refunds";
import { Card, Empty, H2, KeyAdminShell, day } from "../admin-shell";
import { payRefundsAction, refreshRefundBatchAction, refundRowAction, releaseRefundBatchAction, setRefundDetailsAction } from "./actions";
import { AddBox, AddOneRefund, PasteRefunds } from "./add-refunds";

export const dynamic = "force-dynamic";

const PAID: Record<string, string> = { sent: "Sent", unclaimed: "Sent, not claimed yet", paid_by_hand: "Paid by hand" };
const small = { fontSize: 13 } as const;

function RowButton({ id, op, children, gold }: { id: string; op: string; children: ReactNode; gold?: boolean }) {
  return (
    <form action={refundRowAction}>
      <input type="hidden" name="rowId" value={id} />
      <input type="hidden" name="op" value={op} />
      <SubmitOnce className={gold ? "a-btn a-btn-gold" : "a-btn"}>{children}</SubmitOnce>
    </form>
  );
}

/** One refund: who, how much, where it goes, what it is for. `note` is the line that matters in this section. */
function Refund({ r, note, warn, children }: { r: KeyRefund; note?: ReactNode; warn?: boolean; children?: ReactNode }) {
  const about = [r.items, r.store, r.receivedOn && `received ${r.receivedOn}`, r.photoApprovedOn && `photo approved ${r.photoApprovedOn}`].filter(Boolean).join(" · ");
  return (
    <Card style={{ gap: 10, padding: "16px 18px" }}>
      <div className="flex items-baseline justify-between" style={{ gap: 12 }}>
        <b style={{ fontSize: 16, overflowWrap: "anywhere", minWidth: 0 }}>{r.name}</b>
        <b style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{refundMoney(r.amountCents)}</b>
      </div>
      <div className="flex flex-col" style={{ gap: 3, overflowWrap: "anywhere" }}>
        <span style={{ fontSize: 14 }}>{refundDestination(r)}</span>
        {about && <span className="a-mute" style={small}>{about}</span>}
        {r.externalId && <span className="a-dim" style={{ fontSize: 12 }}>{/^https:\/\//.test(r.externalId) ? <a href={r.externalId} target="_blank" rel="noopener noreferrer">Open the email</a> : `Email thread ${r.externalId}`}</span>}
        {note && <span className={warn ? "a-warn" : "a-gold"} style={small}>{note}</span>}
      </div>
      {children && <div className="flex flex-wrap items-start" style={{ gap: 8 }}>{children}</div>}
    </Card>
  );
}

/** The buttons on a refund that is not paid: change, paid by hand, remove. */
function OpenButtons({ r }: { r: KeyRefund }) {
  const again = r.status === "failed" || r.status === "returned";
  return (
    <>
      <RowButton id={r.id} op="paid">I paid this by hand</RowButton>
      <RowButton id={r.id} op="remove">Remove</RowButton>
      <details style={{ flexBasis: "100%" }}>
        <summary style={{ cursor: "pointer", fontSize: 13, padding: "6px 0", color: "#e6c780" }} aria-label={`Change details for ${r.name}`}>{again ? "Fix and try again" : r.handle ? "Change details" : "Add payment details"} ▾</summary>
        <form action={setRefundDetailsAction} className="flex flex-col" style={{ gap: 10, paddingTop: 8, maxWidth: 340 }}>
          <input type="hidden" name="rowId" value={r.id} />
          <label className="a-label">Pay with
            <select name="method" className="a-input a-input-sm" defaultValue={r.method ?? ""}>
              <option value="">Don&apos;t know yet</option>
              <option value="paypal">PayPal</option>
              <option value="venmo">Venmo</option>
            </select>
          </label>
          <label className="a-label">PayPal email, or Venmo phone / @handle
            <input name="handle" className="a-input a-input-sm" defaultValue={r.handle ?? ""} autoComplete="off" autoCapitalize="none" />
          </label>
          <label className="a-label">Refund amount
            <input name="amount" className="a-input a-input-sm" defaultValue={(r.amountCents / 100).toFixed(2)} inputMode="decimal" required autoComplete="off" />
          </label>
          <label className="a-label">Photo approved on
            <input name="photoApprovedOn" type="date" className="a-input a-input-sm" defaultValue={r.photoApprovedOn ?? ""} />
          </label>
          <SubmitOnce className="a-btn a-btn-gold">{again ? "Save and put back in Ready" : "Save"}</SubmitOnce>
        </form>
      </details>
    </>
  );
}

function RefreshButton({ b }: { b: KeyRefundBatch }) {
  return (
    <form action={refreshRefundBatchAction}>
      <input type="hidden" name="rowId" value={b.id} />
      <SubmitOnce className="a-btn">Refresh PayPal status</SubmitOnce>
    </form>
  );
}

/** Refunds for customers who sent an end cap photo: pay everyone who is ready with one button. */
export default async function RefundsPage({ searchParams }: { searchParams: Promise<{ msg?: string; pay?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const board = await refundBoard();
  const { ready, waiting, inFlight, problems, paid, removed, batches, readyCents } = board;
  const live = payoutsLive();
  const now = new Date();
  const confirming = sp.pay === "1" && live && ready.length > 0;
  const shared = sharedDestinations(ready);
  const figure = `${peopleCount(ready.length)} · ${refundMoney(readyCents)}`;
  const open = batches.map((b) => ({ b, rows: inFlight.filter((r) => r.batchId === b.id) })).filter((x) => x.rows.length);
  const refused = batches.map((b) => ({ b, rows: problems.filter((r) => r.batchId === b.id && r.status === "failed") })).filter((x) => x.b.status === "failed" && x.rows.length);
  const sentBatches = batches.filter((b) => b.providerBatchId && !open.some((x) => x.b.id === b.id));
  const total = ready.length + waiting.length + inFlight.length + problems.length + paid.length;

  // The confirm step stands alone: nothing else on the screen to press.
  if (confirming)
    return (
      <KeyAdminShell active="/key-admin/refunds" eyebrow="Refunds" msg={sp.msg} title={<>End cap <span className="k-it">refunds.</span></>}>
        <section className="a-card flex flex-col" style={{ gap: 16, padding: "20px 22px" }} aria-label="Confirm the payment">
          <div className="flex flex-col" style={{ gap: 4 }}>
            <h2 className="k-ser" style={{ fontSize: 34, lineHeight: 1.1 }}>Pay {figure}?</h2>
            <span className="a-gold" style={small}>LIVE: the gold button pays Venmo and PayPal together, all at once, with real money. Check every line first.</span>
          </div>
          <div className="flex flex-col">
            {ready.map((r) => (
              <div key={r.id} className="a-line flex items-baseline justify-between" style={{ gap: 12, padding: "10px 0" }}>
                <span style={{ minWidth: 0, overflowWrap: "anywhere", fontSize: 14 }}>
                  <b>{r.name}</b>
                  <div className="a-mute" style={small}>{refundDestination(r)}</div>
                  {shared.has(r.id) && <div className="a-warn" style={{ fontSize: 12 }}>Another refund on this list goes to the same place. Is that right?</div>}
                </span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{refundMoney(r.amountCents)}</b>
              </div>
            ))}
            {(["venmo", "paypal"] as const).map((m) => {
              const some = ready.filter((r) => r.method === m);
              return (
                <div key={m} className={`flex justify-between a-mute${m === "venmo" ? " a-line" : ""}`} style={{ paddingTop: m === "venmo" ? 12 : 4, paddingBottom: m === "paypal" ? 10 : 0, fontSize: 14 }}>
                  <span>{m === "venmo" ? "Venmo" : "PayPal"} · {peopleCount(some.length)}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{refundMoney(some.reduce((t, r) => t + r.amountCents, 0))}</span>
                </div>
              );
            })}
            <div className="a-line flex justify-between" style={{ paddingTop: 12, fontSize: 16 }}><b>Total</b><b>{refundMoney(readyCents)}</b></div>
          </div>
          <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <form action={payRefundsAction}>
              <input type="hidden" name="confirmed" value={JSON.stringify(ready.map((r) => ({ id: r.id, amountCents: r.amountCents, method: r.method, handle: r.handle })))} />
              <SubmitOnce className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto" }}>Yes, pay {figure}</SubmitOnce>
            </form>
            <Link href="/key-admin/refunds" className="a-btn a-btn-lg">Go back, pay nobody</Link>
          </div>
        </section>
      </KeyAdminShell>
    );

  return (
    <KeyAdminShell active="/key-admin/refunds" eyebrow="Refunds" msg={sp.msg} title={<>End cap <span className="k-it">refunds.</span></>}>
      <section className="a-card flex flex-wrap items-center justify-between" style={{ gap: 16, padding: "20px 22px" }}>
        <div className="flex flex-col" style={{ gap: 4, flex: "1 1 280px" }}>
          <span className="a-mute" style={small}>Ready to pay</span>
          <span className="k-ser" style={{ fontSize: 40, lineHeight: 1.1 }}>{ready.length ? figure : "Nobody yet"}</span>
          <span className={live ? "a-gold" : "a-dim"} style={small}>
            {live ? "LIVE: one button pays Venmo and PayPal together, with real money from your PayPal balance. You see the full list first." : "Pay by hand: live payouts are off, so no money moves from this page. Pay each person yourself, then press “I paid this by hand”."}
          </span>
        </div>
        {live && ready.length > 0 && <Link href="/key-admin/refunds?pay=1" className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto", color: "#1a1206" }}>Pay {figure}</Link>}
      </section>

      {open.map(({ b, rows }) => {
        const check = batchNeedsCheck(b, now);
        const where = <span className="a-mute" style={small}>{day(b.approvedAt)} · {peopleCount(rows.length)} · {refundMoney(rows.reduce((s, r) => s + r.amountCents, 0))} · by {b.approvedBy}</span>;
        const people = <span style={{ fontSize: 14, overflowWrap: "anywhere" }}>{rows.map((r) => `${r.name} ${refundMoney(r.amountCents)}`).join(" · ")}</span>;
        if (!check)
          return (
            <Card key={b.id} title="On its way">
              {where}{people}
              <span className="a-mute" style={small}>{b.providerBatchId ? "PayPal has this batch. Refresh to see how it went." : "Being sent right now. Reload the page in a minute."}</span>
              {b.providerBatchId && <div><RefreshButton b={b} /></div>}
            </Card>
          );
        return (
          <section key={b.id} className="a-card flex flex-col" style={{ gap: 14, boxShadow: "inset 0 0 0 1px #f0a58f" }}>
            <h2 className="k-ser a-warn" style={{ fontSize: 30 }}>Check PayPal</h2>
            <span style={{ fontSize: 15 }}>We don&apos;t know if this batch went out. {b.message ?? "The answer was never saved."} Nobody in it can be paid again until you settle it.</span>
            {where}{people}
            <span className="a-mute" style={small}>Open PayPal and look in your activity for a payout with these people and amounts. Our reference for it is <span style={{ overflowWrap: "anywhere", color: "#f2e8d5" }}>{b.senderBatchId}</span>.</span>
            <div className="flex flex-wrap" style={{ gap: 24 }}>
              <form action={refreshRefundBatchAction} className="flex flex-col" style={{ gap: 10, flex: "1 1 260px" }}>
                <input type="hidden" name="rowId" value={b.id} />
                <label className="a-label"><b style={{ color: "#f2e8d5" }}>It is there</b>Type its PayPal batch number
                  <input name="providerBatchId" className="a-input a-input-sm" required autoComplete="off" autoCapitalize="none" />
                </label>
                <div><SubmitOnce className="a-btn a-btn-gold">Get the result from PayPal</SubmitOnce></div>
              </form>
              <form action={releaseRefundBatchAction} className="flex flex-col" style={{ gap: 10, flex: "1 1 260px" }}>
                <input type="hidden" name="rowId" value={b.id} />
                <b style={small}>It is not there</b>
                <label className="flex items-start" style={{ gap: 8, fontSize: 13 }}><input type="checkbox" name="notInPaypal" required style={{ marginTop: 3 }} />I looked in PayPal at least 10 minutes after paying, and this batch is not there.</label>
                <div><SubmitOnce className="a-btn a-btn-warn">Put them back in Ready</SubmitOnce></div>
              </form>
            </div>
          </section>
        );
      })}

      <AddBox startOpen={total === 0}>
        <div className="flex flex-col" style={{ gap: 28, paddingTop: 18 }}>
          <div className="flex flex-col" style={{ gap: 12 }}><H2>One <span className="k-it">person</span></H2><AddOneRefund formKey={randomUUID()} /></div>
          <div className="flex flex-col" style={{ gap: 12 }}><H2>Paste <span className="k-it">several</span></H2><PasteRefunds columns={REFUND_COLUMNS} /></div>
        </div>
      </AddBox>

      {(problems.length > 0) && (
        <section className="flex flex-col" style={{ gap: 12 }}>
          <H2 sub="These people were not paid.">Didn&apos;t go <span className="k-it">through</span></H2>
          {refused.map(({ b, rows }) => (
            <form key={b.id} action={releaseRefundBatchAction} className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <input type="hidden" name="rowId" value={b.id} />
              <span className="a-warn" style={small}>{b.message}</span>
              <SubmitOnce className="a-btn a-btn-gold">Put {rows.length === 1 ? "this one" : `all ${rows.length}`} back in Ready</SubmitOnce>
            </form>
          ))}
          {problems.map((r) => <Refund key={r.id} r={r} warn note={`${r.status === "returned" ? "Returned" : "Failed"}: ${r.message ?? "no reason given"}`}><OpenButtons r={r} /></Refund>)}
        </section>
      )}

      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub="Photo approved, and we know where to send it.">Ready <span className="k-it">to pay</span></H2>
        {!ready.length && <Empty>Nobody is ready right now.</Empty>}
        {ready.map((r) => <Refund key={r.id} r={r}><OpenButtons r={r} /></Refund>)}
      </section>

      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub="Skipped when you pay.">Waiting on <span className="k-it">details</span></H2>
        {!waiting.length && <Empty>Nobody is waiting.</Empty>}
        {waiting.map((r) => <Refund key={r.id} r={r} warn note={refundWaitingFor(r)}><OpenButtons r={r} /></Refund>)}
      </section>

      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub={paid.length ? `${peopleCount(paid.length)} · ${refundMoney(paid.reduce((s, r) => s + r.amountCents, 0))}` : undefined}>Paid</H2>
        {!paid.length && <Empty>Nobody has been paid yet.</Empty>}
        {sentBatches.map((b) => (
          <div key={b.id} className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
            <span className="a-mute" style={{ ...small, overflowWrap: "anywhere" }}>{day(b.approvedAt)} · {peopleCount(b.itemCount)} · {refundMoney(b.totalCents)} · PayPal batch {b.providerBatchId}{b.providerStatus ? ` · ${b.providerStatus.toLowerCase()}` : ""}</span>
            <RefreshButton b={b} />
          </div>
        ))}
        {paid.map((r) => (
          <Refund key={r.id} r={r} warn={r.status === "unclaimed"} note={`${PAID[r.status]} ${day(r.paidAt)}${r.approvedBy ? ` · by ${r.approvedBy}` : ""}${r.message ? ` · ${r.message}` : ""}`}>
            {r.status === "paid_by_hand" ? <RowButton id={r.id} op="undo">Undo: I didn&apos;t pay this</RowButton> : null}
          </Refund>
        ))}
      </section>

      {removed.length > 0 && (
        <details>
          <summary className="a-mute" style={{ cursor: "pointer", fontSize: 14 }}>Removed ({removed.length}) ▾</summary>
          <div className="flex flex-col" style={{ gap: 12, paddingTop: 12 }}>
            {removed.map((r) => <Refund key={r.id} r={r}><RowButton id={r.id} op="restore">Put back</RowButton></Refund>)}
          </div>
        </details>
      )}
    </KeyAdminShell>
  );
}
