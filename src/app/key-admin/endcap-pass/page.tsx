import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { ENDCAP_DOORS } from "@/lib/key/endcap-doors";
import { passExpiry } from "@/lib/key/endcap-pass";
import { passJoinCount } from "@/lib/key/endcap-pass-service";
import { weekEndsLabel } from "@/lib/key/instore";
import { Info, KeyAdminShell } from "../admin-shell";
import { PassLinksForm } from "./form";

export const dynamic = "force-dynamic";

/**
 * Back Room → Endcap passes: personal fast-pass links for creators David has already gifted or
 * talked to. He emails them himself (his own Gmail); this page sends nothing.
 */
export default async function EndcapPassPage() {
  await requireTeamMember(); // gate before any data loads
  const joined = await passJoinCount().catch(() => 0);
  const until = passExpiry().toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" });
  return (
    <KeyAdminShell active="/key-admin/endcap-pass" eyebrow="People" title={<>Endcap <span className="k-it">passes.</span></>}>
      <p className="b-ctx" style={{ margin: 0 }}>Type their emails. Each one gets their own sign-in link to send.</p>
      <PassLinksForm />
      <Info label="How a pass works">
        One link per creator. They open it, sign in with that email, and they&apos;re in: approved, no waitlist, no onboarding, straight to the endcap finder ({ENDCAP_DOORS.length} stores). Someone signed in with a different email is turned away. The week ends {weekEndsLabel()} (config: inStoreVideo.week.endsAt); links keep working until {until} PT ({KEY_CONFIG.endcap.passGraceDays} grace days). {joined ? `${joined} joined with a pass so far (no application on file).` : ""}
      </Info>
    </KeyAdminShell>
  );
}
