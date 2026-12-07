import Link from "next/link";
import { Cap, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { waitlistCount } from "@/lib/key/service";
import { applyAction } from "../actions";
import { HandleSniffer } from "./handle-sniffer";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  handle: "Add your TikTok or Instagram handle.",
  email: "Add an email so we can send your Key.",
  invite: "You need a Key to get in. Leave your handle and we'll take a look.",
  used: "That Key has already been used.",
  expired: "That Key expired. Leave your handle and we'll take a look.",
  not_found: "We couldn't find that Key.",
  revoked: "That Key was taken back.",
};

/** What the "you're in line" screen says: first time, applying again, and applying after being approved. */
const DONE: Record<string, string> = {
  "1": "We've got your handle. We look at every audience by hand. If it's a fit, a Key lands in your inbox.",
  again: "You were already in line with this email, so we updated your handle. No need to apply again. If it's a fit, a Key lands in your inbox.",
  approved: "This email has already been approved. Your Key is in your inbox: look for an email from Laurel Bath House, and check spam.",
};

/** The waitlist: "No Key?" */
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ done?: string; err?: string }> }) {
  const sp = await searchParams;
  const inLine = (await waitlistCount().catch(() => 0)) + 1;
  return (
    <KeyShell nav={false} background={heroGradient(169, [228, 279, 321, 363, 405])}>
      <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>The door</Cap>
        </div>
        <h1 className="k-ser text-center" style={{ fontSize: 48, lineHeight: "48px" }}>
          {sp.done ? (
            <>
              You&apos;re <span className="k-it">{sp.done === "approved" ? "already in." : "in line."}</span>
            </>
          ) : (
            "No Key?"
          )}
        </h1>
        <div aria-hidden="true" className="flex justify-center" style={{ padding: "6px 0 10px" }}>
          <div className="k-gold" style={{ position: "relative", width: 108, height: 150, borderRadius: "54px 54px 14px 14px", boxShadow: "0 0 30px rgba(255,212,130,.55), 0 12px 18px rgba(0,0,0,.3)" }}>
            <div style={{ position: "absolute", left: 38, top: 40, width: 32, height: 32, borderRadius: 9999, background: "#0b0a09" }} />
            <div style={{ position: "absolute", left: 44, top: 62, width: 20, height: 48, background: "#0b0a09", clipPath: "polygon(25% 0, 75% 0, 100% 100%, 0 100%)" }} />
          </div>
        </div>
        {sp.done ? (
          <div className="flex flex-1 flex-col" style={{ color: "#1a1714", gap: 14 }}>
            <p className="text-center" style={{ fontSize: 15, lineHeight: "22px", color: "#3a342d" }}>
              {DONE[sp.done] ?? DONE["1"]}
            </p>
            <Link href="/key/details" className="k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 600, marginTop: "auto" }}>
              See the details
            </Link>
          </div>
        ) : (
          <form action={applyAction} className="flex flex-1 flex-col" style={{ color: "#1a1714", gap: 14 }}>
            <HandleSniffer />
            <p className="text-center" style={{ fontSize: 15, lineHeight: "22px", color: "#3a342d" }}>
              We are currently invite-only. Please leave your handle and we&apos;ll look at your audience.
            </p>
            {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}
            <label className="k-cap k-label">
              TikTok or IG handle
              <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 15 }} type="text" name="handle" placeholder="@yourhandle" autoCapitalize="none" autoCorrect="off" required />
            </label>
            <div className="grid grid-cols-2" role="radiogroup" aria-label="Where is that handle" style={{ gap: 8 }}>
              {[
                ["tiktok", "TikTok"],
                ["instagram", "Instagram"],
              ].map(([v, l], i) => (
                <label key={v} style={{ display: "block" }}>
                  <input className="k-sr" type="radio" name="platform" value={v} defaultChecked={i === 0} />
                  <span className="k-choice" style={{ height: 44, fontSize: 14 }}>
                    {l}
                  </span>
                </label>
              ))}
            </div>
            <label className="k-cap k-label">
              Email
              <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 15 }} type="email" name="email" placeholder="you@email.com" autoComplete="email" required />
            </label>
            <div className="grid grid-cols-3" style={{ borderTop: "1px solid #1a1714", paddingTop: 12, gap: 10 }}>
              {[
                ["In line", `No. ${inLine.toLocaleString("en-US")}`],
                ["Review", "By hand"],
                ["The test", "Real buyers"],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col" style={{ gap: 3 }}>
                  <span className="k-cap k-cap-b">{k}</span>
                  <span style={{ fontSize: 13 }}>{v}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col" style={{ marginTop: "auto", gap: 8 }}>
              <button type="submit" className="k-pill">
                Submit for approval
              </button>
              <Link href="/key/sign-in" className="k-plain k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 500, color: "#1a1714" }}>
                I have a Key
              </Link>
            </div>
          </form>
        )}
      </main>
    </KeyShell>
  );
}
