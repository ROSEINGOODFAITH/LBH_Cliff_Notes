import Link from "next/link";
import { BigWinStamp, Cap, KeyHero, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { potRateLabel } from "@/lib/key/bonus";
import { KEY_CONFIG } from "@/lib/key/config";
import { expiresInLabel, isWellFormedToken, inviteValidity, needsRequest } from "@/lib/key/invites";
import { getInviteByToken, memberNoLabel, nextMemberNo } from "@/lib/key/service";
import { acceptInviteAction, requestKeyAction } from "../../actions";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { getMemberById } from "@/lib/key/service";
import { IconBanknote, IconBottle, IconGift, IconPot, IconVideo, KeyIconDefs } from "@/components/key/key-icons";
import { pathCopy } from "@/lib/key/path";
import { inviteProblemView } from "@/lib/key/invite-landing";

export const dynamic = "force-dynamic";

/** "Request my Key" sent back (checked again on the server). */
const REQUEST_ERR: Record<string, string> = {
  handle: "Add your TikTok or Instagram handle.",
  email: "Add an email so we can send your Key.",
};

/** Invite landing: "You've been sent a Key." */
export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ err?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const invite = isWellFormedToken(token) ? await getInviteByToken(token) : null;
  const validity = isWellFormedToken(token) ? inviteValidity(invite) : "malformed";

  // Approved from the waitlist: no pitch screen. They applied, so the emailed link goes straight on (see ./open/route.ts).
  if (validity === "ok" && invite && !invite.inviterId && invite.waitlistId) redirect(`/key/i/${token}/open`);
  // Their own Key, already used, opened again while signed in: just take them onward.
  if (validity === "used" && invite?.usedById) {
    const { userId } = await auth();
    if (userId && (await getMemberById(invite.usedById))?.clerkUserId === userId) redirect("/key");
  }

  if (validity !== "ok" || !invite) {
    // Used / expired / replaced Keys lead to Sign in too: never "join the waitlist" alone (see invite-landing.ts).
    const view = inviteProblemView(validity, { waitlistKey: Boolean(invite?.waitlistId && !invite.inviterId) });
    return (
      <KeyShell nav={false} background={heroGradient(150)}>
        <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 18, color: "#f2e8d5" }}>
          <div className="flex items-center justify-between">
            <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
            <Cap style={{ color: "#b3a998" }}>By invitation</Cap>
          </div>
          <h1 className="k-ser text-center" style={{ fontSize: 46, lineHeight: "46px" }}>
            {view.lead} <span className="k-it">{view.italic}</span>
          </h1>
          <div style={{ opacity: 0.35 }}>
            <KeyHero width={260} id="ik" />
          </div>
          <p className="text-center" style={{ color: "#1a1714", fontSize: 15, lineHeight: "22px" }}>
            {view.body}
          </p>
          <Link href={view.primary.href} className="k-pill" style={{ marginTop: "auto" }}>
            {view.primary.label}
          </Link>
          <Link href={view.secondary.href} className="k-plain k-u flex items-center justify-center" style={{ height: 44, marginTop: -8, fontSize: 14, fontWeight: 500, color: "#1a1714" }}>
            {view.secondary.label}
          </Link>
        </main>
      </KeyShell>
    );
  }

  const req = KEY_CONFIG.invites.request;
  const keyNo = memberNoLabel(await nextMemberNo());
  const sender = invite.inviterHandle ?? "Laurel Bath House";
  const path = pathCopy();
  return (
    <KeyShell nav={false} background={heroGradient(182)}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>By invitation</Cap>
        </div>
        <div className="flex flex-col text-center" style={{ gap: 8 }}>
          <h1 className="k-ser" style={{ fontSize: 50, lineHeight: "50px" }}>
            You&apos;ve been <span className="k-it">sent a Key.</span>
          </h1>
          <p style={{ fontSize: 15, color: "#cfc5b4" }}>Here&apos;s what it opens.</p>
        </div>
        <KeyHero width={260} no={keyNo} engraved={invite.inviterHandle ? invite.inviterHandle.replace(/^@/, "").split(/[^a-z0-9]/i)[0] : "LBH"} id="ik" />

        <div className="flex flex-col" style={{ color: "#1a1714", gap: 16 }}>
          <p className="k-ser k-it text-center" style={{ fontSize: 25, lineHeight: "29px" }}>
            Grow it together.
            <br />
            Split it together.
          </p>
          {/* Part 1, as icon lines a skimmer can read in two seconds: the money, the pot, then the same three stops they see after signing up. */}
          <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 12 }}>
            <li className="flex flex-col" style={{ gap: 10, padding: 16, borderRadius: 18, background: "#ece6dc" }}>
              <span className="flex items-baseline" style={{ gap: 10 }}>
                <span className="k-ser k-it" style={{ fontSize: 30, lineHeight: "26px", color: "#8a6420" }}>
                  1
                </span>
                <b style={{ fontSize: 17, lineHeight: "22px" }}>Join the Creator Army</b>
              </span>
              <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8, fontSize: 15, lineHeight: "20px" }}>
                {[
                  { icon: <IconBanknote label="Paid per bottle" quiet size={20} tone="deep" />, text: <b>Get paid on every bottle you sell.</b> },
                  { icon: <IconPot label="The pot" quiet size={20} tone="deep" />, text: <>Laurel Bath House adds {potRateLabel()} of every sale to the pot. Top {KEY_CONFIG.quarterlyBonus.topN} sellers split it each quarter.</> },
                  { icon: <IconBottle label="Scent" quiet size={20} tone="deep" />, text: <>{path.scent.title} {path.scent.sub}</> },
                  { icon: <IconGift label="VIP Ulta box" quiet size={20} tone="deep" />, text: <>{path.box.title} {path.box.sub}</> },
                  { icon: <IconVideo label="Ulta video" quiet size={20} tone="deep" />, text: <>{path.video.title} {path.videoRule}</> },
                ].map((l, i) => (
                  <li key={i} className="flex items-start" style={{ gap: 10, paddingTop: i ? 8 : 0, borderTop: i ? "1px solid #cfc6b8" : undefined }}>
                    <span style={{ lineHeight: 0, marginTop: 0, flexShrink: 0 }}>{l.icon}</span>
                    <span>{l.text}</span>
                  </li>
                ))}
              </ul>
            </li>
            {/* Part 2 is not live: stamped, and quieter than Part 1. */}
            <li id="i-bigwin" className="flex flex-col" style={{ gap: 8, padding: 16, borderRadius: 18, background: "#0b0a09", border: "1.5px solid #5a4a2c" }}>
              <span className="flex flex-wrap items-center justify-between" style={{ gap: 8 }}>
                <span className="flex items-baseline" style={{ gap: 10 }}>
                  <span className="k-ser k-it k-goldt" style={{ fontSize: 30, lineHeight: "26px" }}>
                    2
                  </span>
                  <b className="k-goldt" style={{ fontSize: 17, lineHeight: "22px" }}>
                    The Big Win
                  </b>
                </span>
                <BigWinStamp size="md" onDark />
              </span>
              <span style={{ fontSize: 14, lineHeight: "20px", color: "#cfc5b4" }}>If Laurel Bath House is ever sold, in whole or in part, the army shares in that sale.</span>
            </li>
          </ol>
          <div className="grid grid-cols-3" style={{ borderTop: "1px solid #1a1714", paddingTop: 12, gap: 10 }}>
            {[
              ["Sent by", sender],
              ["Key", `No. ${keyNo}`],
              ["Expires", expiresInLabel(invite.expiresAt)],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col" style={{ gap: 3, minWidth: 0 }}>
                <span className="k-cap k-cap-b">{k}</span>
                <span style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis" }}>{v}</span>
              </div>
            ))}
          </div>
        </div>
        {needsRequest(invite) ? (
          // A member's Key asks David first (Dec 9 2026): handle + email, then "You're in line".
          <form action={requestKeyAction} className="flex flex-col" style={{ marginTop: "auto", gap: 12, color: "#1a1714" }}>
            <input type="hidden" name="token" value={token} />
            <p className="text-center" style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
              {req.intro}
            </p>
            {sp.err && <Notice tone="warn">{REQUEST_ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}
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
            <button type="submit" className="k-pill">
              {req.button}
            </button>
          </form>
        ) : (
          <form action={acceptInviteAction} style={{ marginTop: "auto" }}>
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="k-pill">
              Present your Key
            </button>
          </form>
        )}
        <div className="flex items-center justify-between" style={{ marginTop: -8 }}>
          <Link href="/key/apply" className="k-plain k-u flex items-center" style={{ height: 44, fontSize: 14, fontWeight: 500, color: "#1a1714" }}>
            No Key? Join the waitlist
          </Link>
          <Link href="/key/details" className="k-u flex items-center" style={{ height: 44, fontSize: 14, fontWeight: 600 }}>
            See the details
          </Link>
        </div>
      </main>
    </KeyShell>
  );
}
