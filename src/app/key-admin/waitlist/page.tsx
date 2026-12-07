import { requireTeamMember } from "@/lib/auth";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { emailOutcome, linkOutcome } from "@/lib/key/approval";
import { keyEmailLive, keyEmailOffReason } from "@/lib/key/adapters";
import { appOrigin } from "@/lib/key/session";
import { getWaitlistInvite, listWaitlist } from "@/lib/key/service";
import { AddCreatorLink, PrebuiltTags } from "../prebuilt-tags";
import { prebuildMaps } from "@/lib/key/prebuilt-store";
import { waitlistAction } from "../actions";
import { Card, Empty, KeyAdminShell, day } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Waitlist → Approve: makes a one-time house link (spends no member Key) and emails it to them. */
export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ invite?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, origin, shown, pre] = await Promise.all([listWaitlist(), appOrigin(), sp.invite ? getWaitlistInvite(sp.invite) : null, prebuildMaps()]);
  const link = shown ? `${origin}/key/i/${shown.invite.token}` : null;
  const mail = shown ? emailOutcome(shown.invite, shown.email) : null;
  const code = shown ? linkOutcome(shown.invite) : null; // only set when they will be asked for a code (or to sign in)
  const used = shown ? shown.invite.status === "used" || Boolean(shown.invite.usedAt) : false;
  const emailOff = keyEmailLive() ? null : keyEmailOffReason();
  return (
    <KeyAdminShell active="/key-admin/waitlist" eyebrow="Waitlist" msg={sp.msg} title={<>The <span className="k-it">door.</span></>}>
      <AddCreatorLink />
      {emailOff && (
        <div role="note" className="a-card a-dim" style={{ padding: "12px 18px", fontSize: 13, borderRadius: 14 }}>
          Approval emails are off: {emailOff} Approve still makes the link — copy it and send it yourself.
        </div>
      )}
      {link && mail && shown && (
        <Card title="Their Key" sub={used ? "Already used · they're in" : `Works once · expires in ${KEY_CONFIG.invites.expiryDays} days`}>
          <div role="status" className="flex flex-col" style={{ gap: 4 }}>
            <span className={mail.tone === "ok" ? "a-gold" : "a-warn"} style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>
              {mail.tone === "ok" ? "✓ " : ""}
              {mail.headline}
            </span>
            {mail.detail && <span className="a-mute" style={{ fontSize: 13 }}>{mail.detail}</span>}
            {code && <span className="a-mute" style={{ fontSize: 13 }}>{code}</span>}
          </div>
          <div className="k-mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{link}</div>
          <CopyButton text={link} label="Copy the link" className={mail.tone === "ok" ? "a-btn a-btn-lg" : "a-btn a-btn-gold a-btn-lg"} style={{ alignSelf: "flex-start" }} />
          <span className="a-dim" style={{ fontSize: 12 }}>
            {mail.tone === "ok" ? "The same link is in their email. Copy it only if you also want to text or DM it to them." : `Send it to ${shown.email} yourself (email or DM). Or fix the problem and tap Resend for a fresh link.`}
          </span>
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
                    <PrebuiltTags pre={pre.byWaitlist.get(w.id)} href={w.inviteId ? `/key-admin/add-creator?invite=${w.inviteId}` : undefined} />
                  </td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{w.email}</td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(w.createdAt)}</td>
                  <td className={w.status === "new" ? "a-gold" : "a-mute"} style={{ fontSize: 13 }}>{w.status}</td>
                  <td className="a-num">
                    <form action={waitlistAction} className="flex justify-end" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={w.id} />
                      <input type="hidden" name="current" value={w.inviteId ?? ""} />
                      {!w.joined && <button type="submit" name="op" value="invite" className="a-btn a-btn-gold">{w.status === "invited" ? "Resend" : "Approve"}</button>}
                      {w.status === "new" && <button type="submit" name="op" value="decline" className="a-btn">Not now</button>}
                    </form>
                    {w.status === "invited" && (
                      <div className="a-dim" style={{ fontSize: 12, paddingTop: 4 }}>
                        {w.joined ? "Joined" : w.emailStatus === "sent" ? "Key emailed" : "Key not emailed"}
                        {!w.joined && w.inviteExpiresAt && w.inviteExpiresAt.getTime() <= Date.now() ? " · link expired" : ""}
                      </div>
                    )}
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
