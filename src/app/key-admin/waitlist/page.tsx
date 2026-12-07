import { requireTeamMember } from "@/lib/auth";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { isWellFormedToken } from "@/lib/key/invites";
import { appOrigin } from "@/lib/key/session";
import { listWaitlist } from "@/lib/key/service";
import { waitlistAction } from "../actions";
import { Card, Empty, KeyAdminShell, day } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Waitlist → invite: makes a one-time house link (spends no member Key). */
export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ token?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, origin] = await Promise.all([listWaitlist(), appOrigin()]);
  const link = isWellFormedToken(sp.token) ? `${origin}/key/i/${sp.token}` : null;
  return (
    <KeyAdminShell active="/key-admin/waitlist" eyebrow="Waitlist" msg={sp.msg} title={<>The <span className="k-it">door.</span></>}>
      {link && (
        <Card title="Their Key" sub={`Works once · expires in ${KEY_CONFIG.invites.expiryDays} days`}>
          <div className="k-mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{link}</div>
          <CopyButton text={link} label="Copy the link" className="a-btn a-btn-gold a-btn-lg" style={{ alignSelf: "flex-start" }} />
          <span className="a-dim" style={{ fontSize: 12 }}>Send it to them yourself (email or DM). The app doesn&apos;t email it for you.</span>
        </Card>
      )}
      {!rows.length ? (
        <Empty>Nobody on the waitlist.</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 760 }}>
            <thead><tr><th>Handle</th><th>Email</th><th>Asked</th><th>Status</th><th className="a-num">Action</th></tr></thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id}>
                  <td>
                    <div className="flex flex-wrap" style={{ gap: "2px 14px" }}>
                      {w.tiktokHandle && <a href={`https://www.tiktok.com/@${w.tiktokHandle}`} target="_blank" rel="noreferrer">TikTok @{w.tiktokHandle}</a>}
                      {w.igHandle && <a href={`https://www.instagram.com/${w.igHandle}/`} target="_blank" rel="noreferrer">Instagram @{w.igHandle}</a>}
                      {!w.tiktokHandle && !w.igHandle && "—"}
                    </div>
                  </td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{w.email}</td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(w.createdAt)}</td>
                  <td className={w.status === "new" ? "a-gold" : "a-mute"} style={{ fontSize: 13 }}>{w.status}</td>
                  <td className="a-num">
                    <form action={waitlistAction} className="flex justify-end" style={{ gap: 8 }}>
                      <input type="hidden" name="id" value={w.id} />
                      <button type="submit" name="op" value="invite" className="a-btn a-btn-gold">{w.status === "invited" ? "New link" : "Invite"}</button>
                      {w.status === "new" && <button type="submit" name="op" value="decline" className="a-btn">Not now</button>}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </KeyAdminShell>
  );
}
