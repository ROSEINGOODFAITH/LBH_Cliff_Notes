import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { listMembers } from "@/lib/key/service";
import { grantKeysAction, memberStatusAction } from "../actions";
import { Empty, KeyAdminShell, day, no4 } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Members & Keys: every member, their Keys, and a grant box. */
export default async function MembersPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const rows = await listMembers();
  return (
    <KeyAdminShell active="/key-admin/members" eyebrow="Members & Keys" msg={sp.msg} title={<>Members <span className="k-it">&amp; Keys.</span></>}>
      <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
        Every member starts with {KEY_CONFIG.invites.keysPerMember} Keys. Grant more here (use a minus number to take Keys back). Invite links work once and expire after {KEY_CONFIG.invites.expiryDays} days.
      </p>
      {!rows.length ? (
        <Empty>No members yet. Invite someone from the Waitlist tab.</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 900 }}>
            <thead><tr><th>Member</th><th>Link</th><th>Joined</th><th className="a-num">Lifetime bottles</th><th className="a-num">Keys</th><th>Grant Keys</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>
                    {no4(m.memberNo)} · {m.handle}
                    <div className="a-dim" style={{ fontSize: 12 }}>{m.email}</div>
                  </td>
                  <td className="a-mute k-mono" style={{ fontSize: 12 }}>{m.vanity ? `/${m.vanity}` : "—"}</td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(m.joinedAt)}</td>
                  <td className="a-num">{m.lifetimeBottles.toLocaleString("en-US")}</td>
                  <td className="a-num a-gold">{m.keysAvailable}</td>
                  <td>
                    <form action={grantKeysAction} className="flex" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={m.id} />
                      <label className="k-sr" htmlFor={`g-${m.id}`}>Keys to grant {m.handle}</label>
                      <input id={`g-${m.id}`} className="a-input a-input-sm" style={{ width: 80 }} type="number" name="grant" defaultValue={3} min={-100} max={100} />
                      <button type="submit" className="a-btn a-btn-gold">Grant</button>
                    </form>
                  </td>
                  <td>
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </KeyAdminShell>
  );
}
