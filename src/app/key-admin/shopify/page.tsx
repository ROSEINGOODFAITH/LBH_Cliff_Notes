import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { linksNeedingRealCodes, runShopifyCheck } from "@/lib/key/shopify-check-service";
import type { ShopifyCheck } from "@/lib/key/shopify-check";
import { shopifyAuthLabel } from "@/lib/shopify-auth";
import { makeCodesRealAction } from "../actions";
import { Card, KeyAdminShell, day } from "../admin-shell";

export const dynamic = "force-dynamic";

const Mark = ({ ok }: { ok: boolean }) => (
  <span aria-hidden className={ok ? "a-gold" : "a-warn"} style={{ display: "inline-block", width: 18, fontWeight: 700 }}>
    {ok ? "✓" : "✗"}
  </span>
);

const Row = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className="flex items-baseline" style={{ gap: 6, fontSize: 14, lineHeight: "21px" }}>
    <Mark ok={ok} />
    <span>
      <span className="k-sr">{ok ? "Yes: " : "No: "}</span>
      {children}
    </span>
  </li>
);

/** What to do next, in one line. */
function nextStep(c: ShopifyCheck, pending: number): string {
  if (!c.connected) return "Fix the line above in Vercel (Settings → Environment Variables), redeploy, then check again.";
  if (!c.allScopes)
    return c.authMethod === "client_credentials"
      ? "Add the missing scopes to the app in the Shopify Dev Dashboard (your app → Versions → new version), release it, approve the update on the store if Shopify asks, then check again."
      : "Add the missing scopes to the app in Shopify (Settings → Apps → Develop apps → your app → Admin API scopes), reinstall it, put the new token in SHOPIFY_ADMIN_TOKEN, then check again.";
  if (c.testMode) return `All good. When you are ready for real codes, set KEY_MOCK to 0 (or remove it) in Vercel and redeploy${pending ? `, then come back here and press “Make codes real”` : ""}.`;
  return pending ? "Live. Press “Make codes real” below so the pretend codes work at checkout." : "Live. Every live code is real.";
}

/** Shopify check (token + scopes, read-only, runs even in test mode) and "Make codes real". */
export default async function ShopifyPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [check, pending] = await Promise.all([runShopifyCheck(), linksNeedingRealCodes()]);
  const pretend = pending.filter((l) => l.need === "pretend").length;
  const missing = pending.length - pretend;
  const canRun = !check.testMode && check.canMakeCodes && pending.length > 0;
  const why = check.testMode ? "Test mode is on: turn KEY_MOCK off first" : !check.connected ? "Shopify is not connected" : !check.canMakeCodes ? "The Shopify app is missing write_discounts" : !pending.length ? "Nothing to do" : "Makes each code in Shopify";

  return (
    <KeyAdminShell active="/key-admin/shopify" eyebrow="Shopify" msg={sp.msg} title={<>Shopify <span className="k-it">check.</span></>}>
      <div className="flex flex-wrap" style={{ gap: 24 }}>
        <Card title="Shopify check" sub={`Read-only · asked just now · API ${check.apiVersion}`} style={{ flex: "1 1 420px" }}>
          <ul className="flex flex-col" style={{ gap: 8, listStyle: "none", padding: 0, margin: 0 }}>
            <Row ok={check.connected}>
              {check.connected ? (
                <>
                  Connected to <b style={{ color: "#f2e8d5" }}>{check.shopName}</b>
                  {check.shopDomain ? <span className="a-mute"> · {check.shopDomain}</span> : null}
                </>
              ) : (
                <>
                  Not connected to Shopify. <span className="a-mute">{check.reason}</span>
                </>
              )}
            </Row>
            {check.authMethod ? (
              <Row ok={check.connected}>
                {check.connected
                  ? shopifyAuthLabel(check.authMethod)
                  : `Trying to sign in with ${check.authMethod === "client_credentials" ? "the Dev Dashboard app (client ID + secret)" : "an admin token"}`}
              </Row>
            ) : null}
          </ul>

          <div className="a-line flex flex-col" style={{ gap: 8, paddingTop: 12 }}>
            <span className="a-mute" style={{ fontSize: 13 }}>What the token is allowed to do</span>
            {check.connected ? (
              <ul className="flex flex-col" style={{ gap: 6, listStyle: "none", padding: 0, margin: 0 }}>
                {check.scopes.map((s) => (
                  <Row key={s.scope} ok={s.ok}>
                    <span className="k-mono" style={{ fontSize: 13 }}>{s.scope}</span> <span className="a-mute">· {s.does}</span>
                    {s.via ? <span className="a-dim" style={{ fontSize: 12 }}> · covered by {s.via}</span> : null}
                    {!s.ok ? <span className="a-warn" style={{ fontSize: 12 }}> · missing</span> : null}
                  </Row>
                ))}
              </ul>
            ) : (
              <span className="a-dim" style={{ fontSize: 13 }}>Can&apos;t check scopes until it connects.</span>
            )}
          </div>

          <ul className="a-line flex flex-col" style={{ gap: 8, paddingTop: 12, listStyle: "none", margin: 0, paddingLeft: 0 }}>
            <Row ok={!check.testMode}>{check.testMode ? "Test mode is ON — codes are pretend" : "Test mode is OFF — codes are real"}</Row>
            <Row ok={check.webhookSecretSet}>Webhook secret (SHOPIFY_WEBHOOK_SECRET): {check.webhookSecretSet ? "yes, it is set" : "no, not set — sales won't come in from Shopify"}</Row>
          </ul>

          <div className="a-line flex flex-wrap items-center justify-between" style={{ gap: 12, paddingTop: 12 }}>
            <span style={{ fontSize: 13, lineHeight: "19px", color: "#cfc5b4", flex: "1 1 260px" }}>{nextStep(check, pending.length)}</span>
            <Link href="/key-admin/shopify" className="a-btn a-btn-lg" prefetch={false}>
              Check again
            </Link>
          </div>
        </Card>

        <Card title="Make codes real" sub="Codes made while test mode was on" style={{ flex: "1 1 420px" }}>
          <div className="k-ser" style={{ fontSize: 30, lineHeight: "34px" }}>
            {pending.length
              ? `${pretend} ${pretend === 1 ? "code is" : "codes are"} still pretend${missing ? ` · ${missing} never made it to Shopify` : ""}`
              : "Every live code is real"}
          </div>
          <span className="a-mute" style={{ fontSize: 13, lineHeight: "19px" }}>
            Live codes made by The Key that only exist here, not in Shopify, so they give no discount at checkout. This makes each one in Shopify with the same code and the same settings a new code gets ({Math.round(KEY_CONFIG.shopperDiscountRate * 100)}% off; per-post codes keep their end date). Carried-over codes (Simple Affiliate and others) already exist in Shopify and are never touched. Safe to press twice: Shopify won&apos;t make the same code twice.
          </span>
          <form action={makeCodesRealAction} className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <button type="submit" className="k-gold" disabled={!canRun} title={why} style={{ height: 48, padding: "0 22px", border: 0, borderRadius: 9999, fontSize: 14, fontWeight: 600, cursor: canRun ? "pointer" : "not-allowed", opacity: canRun ? 1 : 0.45 }}>
              Make codes real{pending.length ? ` (${pending.length})` : ""}
            </button>
            {!canRun && pending.length > 0 && <span className="a-dim" style={{ fontSize: 12 }}>Off: {why.toLowerCase()}.</span>}
          </form>
          {pending.length > 0 && (
            <table>
              <caption className="k-sr">Live codes that are not in Shopify yet</caption>
              <tbody>
                {pending.slice(0, 30).map((l) => (
                  <tr key={l.id}>
                    <td className="k-mono">{l.code}</td>
                    <td className="a-mute" style={{ fontSize: 12 }}>{l.need === "pretend" ? "pretend" : "not in Shopify"}</td>
                    <td className="a-mute a-num" style={{ fontSize: 12 }}>{l.expiresAt ? `ends ${day(l.expiresAt)}` : "no end date"}</td>
                  </tr>
                ))}
                {pending.length > 30 && (
                  <tr>
                    <td className="a-dim" colSpan={3}>…and {pending.length - 30} more</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </KeyAdminShell>
  );
}
