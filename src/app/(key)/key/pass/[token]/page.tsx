import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@clerk/nextjs";
import { Cap, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { Countdown } from "@/components/key/countdown";
import { KEY_CONFIG } from "@/lib/key/config";
import { maskEmail, passSecret, verifyPass } from "@/lib/key/endcap-pass";
import { enterWithPass } from "@/lib/key/endcap-pass-service";
import { ENDCAP_DOORS, ENDCAP_HOOKS, ENDCAP_MUST_HAVES } from "@/lib/key/endcap-doors";
import { ULTA_DOORS } from "@/lib/key/ulta-doors";
import { inStoreAdLinkLine, inStoreBonusLabel, inStoreOffer, weekEndsLabel } from "@/lib/key/instore";
import { rateLabel } from "@/lib/key/rates";
import { appOrigin, getKeyUser, getMemberForUser } from "@/lib/key/session";
import { passHandleAction } from "./actions";

export const dynamic = "force-dynamic";

const light = { color: "#f2e8d5" } as const;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <KeyShell nav={false} background={heroGradient(330)}>
      <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 16 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap gold>Endcap week</Cap>
        </div>
        {children}
      </main>
    </KeyShell>
  );
}

/**
 * The endcap fast pass (/key/pass/<token>), the link David emails. One screen:
 *  - signed out: "You're in." with the deal and the countdown, and Sign in with that email;
 *  - signed in with that email: they are made an approved member on the spot (no waitlist,
 *    no onboarding; endcap-pass-service.ts) and land on the endcap finder. One question
 *    only if we know no handle;
 *  - signed in with another email: a polite no, and Sign out.
 */
export default async function PassPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ err?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const now = new Date();
  const check = verifyPass(token, passSecret(), now);
  const here = `/key/pass/${token}`;

  if (!check.ok) {
    return (
      <Shell>
        <h1 className="k-ser" style={{ ...light, fontSize: 44, lineHeight: "46px", marginTop: 24 }}>
          {check.reason === "expired" ? (
            <>
              This link has <span className="k-it">ended.</span>
            </>
          ) : (
            <>
              This link <span className="k-it">doesn&apos;t work.</span>
            </>
          )}
        </h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", color: "#1a1714", marginTop: "auto" }}>{check.reason === "expired" ? "The endcap week is over. Already a member? Sign in." : "Copy the whole link from the email, or sign in."}</p>
        <Link href="/key/sign-in" className="k-pill">
          Sign in
        </Link>
      </Shell>
    );
  }

  const user = await getKeyUser();
  const offer = inStoreOffer(now);

  if (user) {
    const entry = await enterWithPass(token, user, { getMember: getMemberForUser, origin: await appOrigin(), now });
    if (entry.kind === "in") redirect("/key/endcaps");
    if (entry.kind === "need_handle") {
      return (
        <Shell>
          <h1 className="k-ser" style={{ ...light, fontSize: 46, lineHeight: "48px", marginTop: 16 }}>
            You&apos;re <span className="k-it">in.</span>
          </h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", ...light }}>One thing: your handle. It makes your own link, so sales from your ad count for you.</p>
          {sp.err === "handle" && <Notice tone="warn">Add your TikTok or Instagram handle.</Notice>}
          <form action={passHandleAction} className="flex flex-col" style={{ gap: 12, marginTop: "auto" }}>
            <input type="hidden" name="token" value={token} />
            <fieldset className="flex" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
              <legend className="k-sr">Platform</legend>
              {(["tiktok", "instagram"] as const).map((p) => (
                <label key={p} className="flex flex-1 items-center justify-center" style={{ gap: 8, minHeight: 48, borderRadius: 14, background: "#f5f1ea", fontSize: 15, fontWeight: 600, color: "#1a1714", cursor: "pointer" }}>
                  <input type="radio" name="platform" value={p} defaultChecked={p === "tiktok"} style={{ accentColor: "#8a6420" }} />
                  {p === "tiktok" ? "TikTok" : "Instagram"}
                </label>
              ))}
            </fieldset>
            <label className="k-sr" htmlFor="pass-handle">
              Your handle
            </label>
            <input id="pass-handle" name="handle" className="k-input" placeholder="@yourhandle" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required style={{ fontSize: 16 }} />
            <button type="submit" className="k-pill">
              Go to the endcaps
            </button>
          </form>
        </Shell>
      );
    }
    const why =
      entry.kind === "mismatch"
        ? { head: "Wrong email.", body: `This link is for ${maskEmail(entry.passEmail)}. You're signed in as ${user.email ?? "another email"}. Sign out, then open the link again.` }
        : entry.kind === "unverified"
          ? { head: "Check your email.", body: "Finish signing in with the code we emailed you, then open the link again." }
          : entry.kind === "removed"
            ? { head: "Your Key is off.", body: "Reply to the email this link came in and we'll sort it out." }
            : { head: "Something went wrong.", body: "Open the link again. If it keeps happening, reply to the email." };
    return (
      <Shell>
        <h1 className="k-ser" style={{ ...light, fontSize: 44, lineHeight: "46px", marginTop: 24 }}>
          {why.head}
        </h1>
        <p role="alert" style={{ margin: 0, fontSize: 15, lineHeight: "22px", color: "#1a1714", marginTop: "auto", overflowWrap: "anywhere" }}>
          {why.body}
        </p>
        {entry.kind === "mismatch" || entry.kind === "unverified" ? (
          <SignOutButton redirectUrl={here}>
            <button type="button" className="k-pill">
              Sign out
            </button>
          </SignOutButton>
        ) : (
          <Link href="/key" className="k-pill">
            Go to The Key
          </Link>
        )}
      </Shell>
    );
  }

  // Signed out: the one-screen "You're in." Before an account exists, everyone is on the standard link rate.
  const rate = rateLabel(KEY_CONFIG.commissionRate);
  const signIn = `/key/sign-in?redirect_url=${encodeURIComponent(here)}`;
  const signUp = `/key/sign-up?redirect_url=${encodeURIComponent(here)}`;
  return (
    <Shell>
      <div className="flex flex-col" style={{ gap: 8, marginTop: 8 }}>
        <h1 className="k-ser" style={{ ...light, fontSize: 52, lineHeight: "52px" }}>
          You&apos;re <span className="k-it">in.</span>
        </h1>
        <p style={{ margin: 0, fontSize: 18, lineHeight: "25px", fontWeight: 600, ...light }}>We&apos;re in {ULTA_DOORS.length} Ulta stores. {ENDCAP_DOORS.length} of them have our endcap this week.</p>
        <p style={{ margin: 0, fontSize: 16, lineHeight: "23px", ...light }}>
          We pay <b>{inStoreBonusLabel(offer.bonusCents)} per approved video</b> of you next to our endcap (or our shelf), filmed inside the store.
        </p>
      </div>
      {offer.coversAds && (
        <div className="flex flex-col" style={{ gap: 6 }}>
          <Countdown endsAt={KEY_CONFIG.inStoreVideo.week.endsAt} serverNow={now.getTime()} dark />
          <span style={{ fontSize: 12, color: "#b3a998" }}>Ends {weekEndsLabel()}</span>
        </div>
      )}
      <ul className="flex flex-col" style={{ margin: 0, padding: 14, listStyle: "none", gap: 8, borderRadius: 18, background: "rgba(11,10,9,.55)" }}>
        <li style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600, ...light }}>1. Find your Ulta endcap and film a video next to it.</li>
        <li style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600, ...light }}>2. Send the video in for approval.</li>
        <li style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600, ...light }}>3. We pay {inStoreBonusLabel(offer.bonusCents)} per video once it&apos;s filmed and approved. Up to {KEY_CONFIG.inStoreVideo.maxPerCreator} per creator.</li>
        <li style={{ fontSize: 14, lineHeight: "20px", color: "#e6dccb" }}>No endcap near you, but open to an Ulta video? Film next to our shelf at any Ulta that carries us. Same {inStoreBonusLabel(offer.bonusCents)}.</li>
        {offer.coversAds && <li style={{ fontSize: 14, lineHeight: "20px", color: "#e6dccb" }}>{inStoreAdLinkLine(rate)}</li>}
      </ul>
      <div className="flex flex-col" style={{ gap: 6, padding: "12px 14px", borderRadius: 14, background: "rgba(11,10,9,.55)" }}>
        <span className="k-cap k-label" style={{ color: "#e6c780" }}>What to film</span>
        <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#f2e8d5" }}>You, talking about Laurel Bath House, inside the store. Three must-haves:</span>
        <ol style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
          {ENDCAP_MUST_HAVES.map((t) => (
            <li key={t} style={{ fontSize: 14, lineHeight: "20px", color: "#e6dccb" }}>
              {t}
            </li>
          ))}
        </ol>
        <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, marginTop: 4, color: "#f2e8d5" }}>Hook ideas</span>
        <ul style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
          {ENDCAP_HOOKS.map((h) => (
            <li key={h} style={{ fontSize: 14, lineHeight: "20px", color: "#e6dccb" }}>
              &ldquo;{h}&rdquo;
            </li>
          ))}
        </ul>
        <span style={{ fontSize: 13, lineHeight: "18px", color: "#b3a998" }}>Or use any hook you think grabs people. The rest is up to you.</span>
      </div>
      <div className="flex flex-col" style={{ gap: 8, marginTop: "auto" }}>
        <Link href={signIn} className="k-pill">
          Sign in with {maskEmail(check.email)}
        </Link>
        <Link href={signUp} className="k-plain k-u flex items-center justify-center" style={{ minHeight: 44, fontSize: 14, fontWeight: 600, color: "#1a1714" }}>
          First time? Make your login
        </Link>
        <span className="text-center" style={{ fontSize: 12, lineHeight: "17px", color: "#3a342d" }}>
          Use the email this link was sent to. We send you a code.
        </span>
      </div>
    </Shell>
  );
}
