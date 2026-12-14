import { approveTrialAction, fixEmailAction, spamAction, waitlistAction } from "./actions";
import { day } from "./admin-shell";

/** A waitlist row that was decided (approved, or sent the trial) but has not signed up yet. */
export type PendingRow = {
  id: string;
  status: string;
  email: string;
  tiktokHandle: string | null;
  igHandle: string | null;
  createdAt: Date;
  inviteId: string | null;
  emailStatus: string | null;
  inviteExpiresAt: Date | null;
  trialCode: string | null;
  notNowTrial?: boolean | null;
  joined: boolean;
};

/** Decided and not joined yet: approved (Key sent) or sent the trial. Dec 11 2026: these live on Members & Keys, not the Waitlist. */
export function isPendingSignup(r: { status: string; joined: boolean }): boolean {
  return !r.joined && (r.status === "invited" || r.status === "trial");
}

/**
 * Members & Keys → "Approved · not signed up yet". Resend makes a fresh Key and emails it (same as the
 * Waitlist's Resend); Approve puts a trial applicant straight into the program; Mark spam switches a trial code off; Edit email fixes a mistyped address and sends
 * their Key or trial email again. Once they sign up they show in the members table.
 */
export function PendingSignups({ rows }: { rows: PendingRow[] }) {
  if (!rows.length) return null;
  return (
    <details open className="a-card" style={{ padding: "12px 18px", borderRadius: 14 }}>
      <summary className="flex flex-wrap items-baseline" style={{ gap: 10 }}>
        <span className="k-ser k-goldt" style={{ fontSize: 22 }}>Approved · not signed up yet</span>
        <span className="a-tag a-tag-gold">{rows.length}</span>
        <span className="a-dim" style={{ fontSize: 12 }}>They have their Key or trial. They move into the table below once they sign up.</span>
      </summary>
      <div style={{ overflowX: "auto", paddingTop: 10 }}>
        <table style={{ minWidth: 900 }}>
          <thead><tr><th>Handle</th><th>Email</th><th>Asked</th><th>What they got</th><th className="a-num">Action</th></tr></thead>
          <tbody>
            {rows.map((w) => {
              const expired = w.inviteExpiresAt ? w.inviteExpiresAt.getTime() <= Date.now() : false;
              return (
                <tr key={w.id}>
                  <td style={{ fontSize: 13 }}>
                    {w.tiktokHandle && <a href={`https://www.tiktok.com/@${w.tiktokHandle}`} target="_blank" rel="noreferrer">TikTok @{w.tiktokHandle}</a>}
                    {w.igHandle && <a href={`https://www.instagram.com/${w.igHandle}/`} target="_blank" rel="noreferrer">Instagram @{w.igHandle}</a>}
                    {!w.tiktokHandle && !w.igHandle && "—"}
                  </td>
                  <td className="a-mute" style={{ fontSize: 13, overflowWrap: "anywhere" }}>
                    {w.email}
                    <details style={{ marginTop: 4 }}>
                      <summary className="a-dim" style={{ fontSize: 12, cursor: "pointer" }}>Edit email</summary>
                      <form action={fixEmailAction} className="flex flex-wrap items-center" style={{ gap: 6, marginTop: 6 }}>
                        <input type="hidden" name="rowId" value={w.id} />
                        <input className="a-input a-input-sm" type="email" name="email" defaultValue={w.email} required aria-label={`Correct email for ${w.email}`} style={{ width: 220, fontSize: 16 }} />
                        <button type="submit" className="a-btn a-btn-sm" title={w.status === "trial" ? "Fixes the address, moves their trial code to it, and sends the trial email again" : "Fixes the address and emails them a fresh Key"}>
                          Save + resend
                        </button>
                      </form>
                    </details>
                  </td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(w.createdAt)}</td>
                  <td style={{ fontSize: 13 }}>
                    {w.status === "trial" ? (
                      <>
                        <span className="a-tag">{w.notNowTrial ? "Trial · from Not now" : "Trial"}</span>{" "}
                        <span className="a-mute k-mono">{w.trialCode ?? ""}</span>
                      </>
                    ) : (
                      <span className={expired ? "a-warn" : "a-mute"}>
                        {w.emailStatus === "sent" ? "Key emailed" : "Key not emailed"}
                        {expired ? " · link expired" : ""}
                      </span>
                    )}
                  </td>
                  <td className="a-num">
                    {w.status === "trial" ? (
                      <div className="flex flex-wrap items-center justify-end" style={{ gap: 6 }}>
                        <form action={approveTrialAction}>
                          <input type="hidden" name="rowId" value={w.id} />
                          <button type="submit" className="a-btn a-btn-gold a-btn-sm" title="Puts them in the program now: emails their Key, retires the trial link and switches the trial code off">
                            Approve
                          </button>
                        </form>
                        <form action={spamAction}>
                          <input type="hidden" name="rowId" value={w.id} />
                          <button type="submit" name="op" value="mark" className="a-btn a-btn-sm" title="Switches their trial code off in Shopify, retires their unused trial link, and moves them to Suspected spam">
                            Mark spam
                          </button>
                        </form>
                      </div>
                    ) : (
                      <form action={waitlistAction}>
                        <input type="hidden" name="rowId" value={w.id} />
                        <input type="hidden" name="current" value={w.inviteId ?? ""} />
                        <button type="submit" name="op" value="invite" className={expired ? "a-btn a-btn-gold a-btn-sm" : "a-btn a-btn-sm"}>Resend</button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
