import Link from "next/link";
import { Cap, Chk, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { IconBanknote, IconBottle, IconClock, IconMail, IconVideo, KeyIconDefs } from "@/components/key/key-icons";
import { pathFigures } from "@/lib/key/path";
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
  "1": "If it's a fit, your Key lands in your inbox. Check spam too.",
  again: "You were already in line with this email, so we updated your handle. No need to apply again. If it's a fit, a Key lands in your inbox.",
  approved: "This email has already been approved. Your Key is in your inbox: look for an email from Laurel Bath House, and check spam.",
};

/** The waitlist: "Join the Creator Army." What it is, what you get (three icons), one form, one button. */
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ done?: string; err?: string }> }) {
  const sp = await searchParams;
  const inLine = (await waitlistCount().catch(() => 0)) + 1;
  const f = pathFigures();
  return (
    <KeyShell nav={false} background={heroGradient(150, [200, 240, 272, 300, 330])}>
      <KeyIconDefs />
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
            <>
              Join the <span className="k-it">Creator Army.</span>
            </>
          )}
        </h1>
        <div aria-hidden="true" className="flex justify-center" style={{ padding: "0 0 4px" }}>
          <div className="k-gold" style={{ position: "relative", width: 72, height: 100, borderRadius: "36px 36px 10px 10px", boxShadow: "0 0 30px rgba(255,212,130,.55), 0 12px 18px rgba(0,0,0,.3)" }}>
            <div style={{ position: "absolute", left: 25, top: 26, width: 22, height: 22, borderRadius: 9999, background: "#0b0a09" }} />
            <div style={{ position: "absolute", left: 29, top: 41, width: 14, height: 33, background: "#0b0a09", clipPath: "polygon(25% 0, 75% 0, 100% 100%, 0 100%)" }} />
          </div>
        </div>
        {sp.done ? (
          <div className="flex flex-1 flex-col" style={{ color: "#1a1714", gap: 14 }}>
            {sp.done !== "approved" && (
              <ol aria-label="What happens next" className="grid grid-cols-3" style={{ margin: 0, padding: "14px 10px", listStyle: "none", gap: 6, background: "#ece6dc", borderRadius: 20, textAlign: "center" }}>
                {[
                  { icon: <Chk />, label: "Handle in", done: true },
                  { icon: <IconClock label="Review" quiet size={22} tone="deep" />, label: "We review by hand" },
                  { icon: <IconMail label="Email" quiet size={22} tone="deep" />, label: "Your Key, by email" },
                ].map((st) => (
                  <li key={st.label} className="flex flex-col items-center" style={{ gap: 6, fontSize: 13, lineHeight: "17px", fontWeight: st.done ? 600 : 400 }}>
                    <span className="flex items-center justify-center" style={{ height: 26 }}>
                      {st.icon}
                    </span>
                    {st.label}
                  </li>
                ))}
              </ol>
            )}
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
            <ul aria-label="What you get" className="grid grid-cols-3" style={{ margin: 0, padding: "14px 8px", listStyle: "none", gap: 6, background: "#ece6dc", borderRadius: 20, textAlign: "center" }}>
              {[
                { icon: <IconBanknote label="Paid" quiet size={24} tone="deep" />, label: "Paid on every bottle" },
                { icon: <IconBottle label="Scent" quiet size={24} tone="deep" />, label: "A free scent" },
                { icon: <IconVideo label="Ulta video" quiet size={24} tone="deep" />, label: `${f.videoBonus} per approved Ulta video` },
              ].map((b) => (
                <li key={b.label} className="flex flex-col items-center" style={{ gap: 6, fontSize: 13, lineHeight: "17px", fontWeight: 600 }}>
                  {b.icon}
                  {b.label}
                </li>
              ))}
            </ul>
            <p className="text-center" style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
              Invite-only. Leave your handle. We look at every audience by hand.
            </p>
            {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}
            <label className="k-cap k-label">
              TikTok or IG handle
              <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 16 }} type="text" name="handle" placeholder="@yourhandle" autoCapitalize="none" autoCorrect="off" required />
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
              <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 16 }} type="email" name="email" placeholder="you@email.com" autoComplete="email" required />
            </label>
            <div className="flex flex-col" style={{ marginTop: "auto", gap: 8 }}>
              <button type="submit" className="k-pill">
                Submit for approval
              </button>
              <span className="k-cap text-center" style={{ color: "#4f4840", letterSpacing: ".12em" }}>
                You&apos;ll be No. {inLine.toLocaleString("en-US")} in line
              </span>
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
