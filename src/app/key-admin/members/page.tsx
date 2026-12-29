import { Suspense } from "react";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { listMembers, listWaitlist, vipBoxByMember } from "@/lib/key/service";
import { PendingSignups, isPendingSignup } from "../pending-signups";
import { SIMPLE_AFFILIATE_DONE_LABEL, SIMPLE_AFFILIATE_REMINDER, movedState } from "@/lib/key/prebuilt";
import { prebuildMaps } from "@/lib/key/prebuilt-store";
import { memberRates, rateInputValue, rateLabel } from "@/lib/key/rates";
import { changeCodeAction, grantKeysAction, memberStatusAction, vipAction } from "../actions";
import { earlierWords } from "@/lib/key/change-word-service";
import { daysLeftToSell, earnedOrGivenVip, pauseClockRuns } from "@/lib/key/filter";
import { memberRatesAction, simpleAffiliateDoneAction } from "../prebuilt-actions";
import { AddCreatorLink, PrebuiltTags } from "../prebuilt-tags";
import { StorefrontClashWarning } from "../storefront-clash";
import { Empty, KeyAdminShell, day, no4 } from "../admin-shell";
import { PayoutEditor } from "../payout-editor";
import { SubmitOnce } from "@/components/key/key-client";

export const dynamic = "force-dynamic";

/** Members & Keys: every member, their Keys, and a grant box. */
export default async function MembersPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, boxes, pre, wait, earlier] = await Promise.all([listMembers(), vipBoxByMember(), prebuildMaps(), listWaitlist(), earlierWords()]);
  const pending = wait.filter(isPendingSignup);
  const std = { link: rateLabel(KEY_CONFIG.commissionRate), ulta: rateLabel(KEY_CONFIG.ultaReceiptCommissionRate) };
  const goal = KEY_CONFIG.path.vipBoxUnlockBottles;
  /** How close a member is to the VIP Ulta box: "2 of 3", "unlocked" (can claim), "asked" (on the ship list) or "sent". */
  const vip = (id: string, bottles: number) => {
    const status = boxes.get(id);
    if (status === "sent") return "sent";
    if (status === "requested") return "asked";
    return bottles >= goal ? "unlocked" : `${Math.max(0, bottles)} of ${goal}`;
  };
  return (
    <KeyAdminShell active="/key-admin/members" eyebrow="Members & Keys" msg={sp.msg} title={<>Members <span className="k-it">&amp; Keys.</span></>}>
      <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
        Every member starts with {KEY_CONFIG.invites.keysPerMember} Keys. Grant more here (use a minus number to take Keys back). Invite links work once and expire after {KEY_CONFIG.invites.expiryDays} days.
      </p>
      <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
        <b style={{ color: "#f2e8d5" }}>Their rate:</b> everyone earns {std.link} on link and code sales and {std.ulta} on Ulta receipts. Type a different percent to give one member their own rate (up to {rateLabel(KEY_CONFIG.memberRates.maxRate)}); clear the box to go back to the standard rate. It applies to new sales only. Sales already credited keep the rate they were credited at, and only that member and you ever see it.
      </p>
      <AddCreatorLink />
      <Suspense fallback={null}>
        <StorefrontClashWarning members={rows} />
      </Suspense>
      <PendingSignups rows={pending} />
      {!rows.length ? (
        <Empty>No members yet. Invite someone from the Waitlist tab.</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 1460 }}>
            <thead><tr><th>Member</th><th>Link</th><th>Joined</th><th className="a-num">Lifetime bottles</th><th>VIP box</th><th>Their rate</th><th>Paid by</th><th className="a-num">Keys</th><th>Grant Keys</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((m) => {
                const built = pre.byMember.get(m.id);
                const moved = movedState(built);
                const r = memberRates(m);
                return (
                <tr key={m.id}>
                  <td style={{ maxWidth: 330 }}>
                    {no4(m.memberNo)} · {m.handle}
                    <div className="a-dim" style={{ fontSize: 12 }}>{m.email}</div>
                    <div className="flex flex-wrap items-center" style={{ gap: 6, paddingTop: 6 }}>
                      {m.vip ? <span className="a-vip">★ {KEY_CONFIG.vip.badge}</span> : <span className="a-tag">Not VIP</span>}
                      {m.trialStartedAt && <span className="a-tag">{!m.vip ? "Trial" : m.vipSource === "team" ? "Trial · added by you" : "Trial · sold"}</span>}
                      <form action={vipAction}>
                        <input type="hidden" name="rowId" value={m.id} />
                        <button type="submit" name="op" value={m.vip ? "remove" : "add"} className={m.vip ? "a-btn a-btn-sm" : "a-btn a-btn-gold a-btn-sm"} aria-label={`${m.vip ? "Remove from VIP" : "Add to VIP"}: ${m.handle}`}>
                          {m.vip ? "Remove from VIP" : "Add to VIP"}
                        </button>
                      </form>
                    </div>
                    <PrebuiltTags pre={built} />
                    {built?.claimNote && <div className="a-warn" style={{ fontSize: 12, paddingTop: 6 }}>{built.claimNote}</div>}
                    {moved === "open" && built && (
                      <form action={simpleAffiliateDoneAction} role="note" className="flex flex-col" style={{ gap: 8, marginTop: 8, padding: "10px 12px", border: "1px solid #6b3a2e", borderRadius: 12 }}>
                        <input type="hidden" name="rowId" value={built.id} />
                        <input type="hidden" name="back" value="/key-admin/members" />
                        <span className="a-warn" style={{ fontSize: 13, lineHeight: "18px" }}>{SIMPLE_AFFILIATE_REMINDER}</span>
                        <button type="submit" className="a-btn a-btn-gold a-btn-lg" style={{ alignSelf: "flex-start" }} aria-label={`${SIMPLE_AFFILIATE_DONE_LABEL} for ${m.handle}`}>{SIMPLE_AFFILIATE_DONE_LABEL}</button>
                      </form>
                    )}
                    {moved === "done" && built && (
                      <div className="a-mute" style={{ fontSize: 12, paddingTop: 6 }}>
                        ✓ {SIMPLE_AFFILIATE_DONE_LABEL} · {built.movedConfirmedBy} · {day(built.movedConfirmedAt)}
                      </div>
                    )}
                  </td>
                  <td className="a-mute k-mono" style={{ fontSize: 12 }}>
                    {m.vanity ? `/${m.vanity}` : "—"}
                    {earlier.get(m.id)?.map((w) => <div key={w} className="a-dim" style={{ fontSize: 11, paddingTop: 3 }}>/{w} still works</div>)}
                    {m.vanity && (m.status === "active" || m.status === "paused") && (
                      <details style={{ paddingTop: 6 }}>
                        <summary style={{ cursor: "pointer" }} aria-label={`Change code for ${m.handle}`}>Change code</summary>
                        <form action={changeCodeAction} className="flex flex-col" style={{ gap: 8, paddingTop: 8, width: 190 }}>
                          <input type="hidden" name="rowId" value={m.id} />
                          <input className="a-input a-input-sm" name="word" required minLength={3} maxLength={20} pattern="[A-Za-z]{3,20}" title="3 to 20 letters, no numbers" autoComplete="off" placeholder="New code, letters only" aria-label={`New code for ${m.handle}`} />
                          <span className="a-dim" style={{ fontSize: 11, lineHeight: "15px" }}>Sets their code and link. The old ones keep working and keep paying them.</span>
                          <SubmitOnce className="a-btn a-btn-gold">Change</SubmitOnce>
                        </form>
                      </details>
                    )}
                  </td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(m.joinedAt)}</td>
                  <td className="a-num">{m.lifetimeBottles.toLocaleString("en-US")}</td>
                  <td className="a-mute" style={{ fontSize: 13, whiteSpace: "nowrap" }}>{vip(m.id, m.lifetimeBottles)}</td>
                  <td>
                    {/* The key puts the saved rates back in the boxes after a save or a refused one (the message changes). */}
                    <form key={sp.msg ?? ""} action={memberRatesAction} className="flex items-end" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={m.id} />
                      <label className="flex flex-col a-dim" style={{ gap: 3, fontSize: 11 }}>
                        Link %
                        <input className="a-input a-input-sm" style={{ width: 72 }} name="linkRate" inputMode="decimal" defaultValue={rateInputValue(m.commissionRateBps)} placeholder={std.link.replace("%", "")} aria-label={`Link and code rate for ${m.handle}, percent`} />
                      </label>
                      <label className="flex flex-col a-dim" style={{ gap: 3, fontSize: 11 }}>
                        Ulta %
                        <input className="a-input a-input-sm" style={{ width: 72 }} name="ultaRate" inputMode="decimal" defaultValue={rateInputValue(m.ultaReceiptRateBps)} placeholder={std.ulta.replace("%", "")} aria-label={`Ulta receipt rate for ${m.handle}, percent`} />
                      </label>
                      <button type="submit" className="a-btn" style={{ height: 40 }} aria-label={`Save rates for ${m.handle}`}>Save</button>
                    </form>
                    <div className={r.linkIsOwn || r.ultaIsOwn ? "a-gold" : "a-dim"} style={{ fontSize: 12, paddingTop: 4 }}>
                      {r.linkIsOwn || r.ultaIsOwn ? `Own rate: ${rateLabel(r.link)} link · ${rateLabel(r.ulta)} Ulta` : "Standard"}
                    </div>
                  </td>
                  <td style={{ minWidth: 190 }}>
                    {/* The key puts the saved choice back in the form after a save or a refused one (the message changes). */}
                    <PayoutEditor key={sp.msg ?? ""} memberId={m.id} handle={m.handle} member={m} back="/key-admin/members" />
                  </td>
                  <td className="a-num a-gold">{m.keysAvailable}</td>
                  <td>
                    <form action={grantKeysAction} className="flex" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={m.id} />
                      <label className="k-sr" htmlFor={`g-${m.id}`}>Keys to grant {m.handle}</label>
                      <input id={`g-${m.id}`} className="a-input a-input-sm" style={{ width: 80 }} type="number" name="grant" defaultValue={3} min={-100} max={100} />
                      <SubmitOnce className="a-btn a-btn-gold">Grant</SubmitOnce>
                    </form>
                  </td>
                  <td>
                    {m.status === "paused" && (
                      <form action={memberStatusAction} className="flex flex-col" style={{ gap: 6, paddingBottom: 8 }}>
                        <input type="hidden" name="rowId" value={m.id} />
                        <input type="hidden" name="status" value="active" />
                        <span className="a-warn" style={{ fontSize: 12, lineHeight: "16px" }}>
                          Paused {m.pausedAt ? day(m.pausedAt) : ""} · {m.pauseReason === "no_sale_30d" ? "no sale in 30 days" : "by the team"}
                        </span>
                        <button type="submit" name="op" value="unpause" className="a-btn a-btn-gold" style={{ alignSelf: "flex-start" }} aria-label={`Un-pause ${m.handle}`}>
                          Un-pause
                        </button>
                      </form>
                    )}
                    {!earnedOrGivenVip(m) && pauseClockRuns(m) && m.lifetimeBottles <= 0 && (
                      <div className="a-dim" style={{ fontSize: 12, paddingBottom: 6 }}>No sale yet · {daysLeftToSell(m)} days to sell</div>
                    )}
                    <form action={memberStatusAction} className="flex" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={m.id} />
                      <label className="k-sr" htmlFor={`s-${m.id}`}>Status for {m.handle}</label>
                      <select id={`s-${m.id}`} name="status" className="a-input a-input-sm" style={{ width: 130 }} defaultValue={m.status === "onboarding" ? "" : m.status}>
                        {m.status === "onboarding" && <option value="">signing up</option>}
                        <option value="active">active</option>
                        <option value="paused">paused</option>
                        <option value="removed">removed</option>
                      </select>
                      <button type="submit" className="a-btn">Save</button>
                    </form>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </KeyAdminShell>
  );
}
