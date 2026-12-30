import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { adapterStatus } from "@/lib/key/adapters";
import { quarterAlertStatus } from "@/lib/key/quarter-alert-service";
import { Info, KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Setup: which outside services are switched on. Moved here from the bottom of the old Command Center. */
export default async function SetupPage() {
  await requireTeamMember(); // gate before any data loads
  const live = adapterStatus();
  const alert = quarterAlertStatus();
  const rows: Array<[string, boolean, string?]> = [
    ["Shopify orders coming in", live.webhook],
    ["Shopify codes, draft orders, store credit", live.shopify],
    ["PayPal + Venmo payouts", live.payouts],
    ["Receipt reader", live.ocr],
    ["TikTok #ad check", live.tiktokAdCheck],
    ["Instagram #ad check", live.instagramAdCheck],
    ["Photo storage", live.storage],
    ["Approval email", live.email],
    ["No-code sign-up link", live.clerkInvite],
    ["Quarter-end alert email", alert.on, alert.on ? undefined : alert.reason],
  ];
  return (
    <KeyAdminShell active="/key-admin/setup" eyebrow="Setup" title={<>What&apos;s <span className="k-it">on.</span></>}>
      <div className="b-menu" role="list" aria-label="What's switched on">
        {rows.map(([label, on, why], i) => (
          <div key={label} role="listitem" className="flex items-center justify-between" style={{ gap: 12, minHeight: 56, padding: "8px 18px", borderTop: i ? "1px solid #2a2622" : 0 }}>
            <span style={{ fontSize: 16, minWidth: 0 }}>
              {label}
              {why ? <span className="a-dim" style={{ display: "block", fontSize: 13 }}>{why}</span> : null}
            </span>
            <span className={on ? "a-tag a-tag-gold" : "a-tag"} style={{ flex: "none", height: 26, padding: "0 12px", fontSize: 13 }}>
              {on ? "On" : "Test mode"}
            </span>
          </div>
        ))}
      </div>
      <Link href="/key-admin/shopify" className="a-btn a-btn-lg" style={{ alignSelf: "flex-start" }}>
        Check Shopify →
      </Link>
      <Info label="For whoever sets this up">
        “Test mode” means nothing real happens for that piece: no money moves and nothing is sent. Each one is switched on with a setting on the server (see KEY_SETUP.md). The amounts and rates creators see come from one settings file, src/lib/key/config.ts.
      </Info>
    </KeyAdminShell>
  );
}
