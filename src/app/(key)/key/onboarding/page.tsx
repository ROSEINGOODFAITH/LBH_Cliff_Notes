import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BackLink, Cap, Chk, GoldKey, InfoDot, KeyShell, LinkText, Notice, Steps, heroGradient } from "@/components/key/key-ui";
import { ScentCards, ShipToBlock } from "@/components/key/path-parts";
import { CopyButton, SaveQrButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { isWellFormedToken, needsRequest } from "@/lib/key/invites";
import { qrSvg } from "@/lib/key/qr";
import { memberSeedFromApplication, onboardingHandleFields } from "@/lib/key/approval";
import { getKeyUser, getMemberForUser, INVITE_COOKIE } from "@/lib/key/session";
import { activeMemberCount, applicationForInvite, getInviteByToken, getMemberByClerkId, getMonthScents, getShipRequests, mainLink, memberNoLabel, updateMember } from "@/lib/key/service";
import { claimKeyWithLink, ensureMemberLink } from "@/lib/key/onboarding-service";
import { decodeShipDraft, isShipDraftError, SHIP_DRAFT_COOKIE, shipForForm } from "@/lib/key/onboarding";
import { findMonthScent, ONBOARDING_STEP, onboardingHasScent, onboardingSteps, scentReachOut } from "@/lib/key/path";
import { displayLink, fullLink } from "@/lib/key/vanity";
import { shopperOfferLabel } from "@/lib/key/prebuilt";
import { TwoWayDeal } from "@/components/key/filter-parts";
import { changeWordAction, onboardCodeAction, onboardHandlesAction, onboardScentAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  handle: "Add at least one handle.",
  address: "We need a street, city and ZIP to send it.",
  scent: "Tap a scent first. Or tap Skip for now.",
  picked: "Your scent is already picked.",
  word: "We couldn't set up your code automatically. Pick a word below.",
};

/**
 * Onboarding, link first (Dec 9 2026). Steps (path.ts onboardingSteps):
 *   waitlist approval:  1 Here's your link and code → 2 Pick your scent (optional) → Home
 *   trial member:       1 Here's your link and code → Home (no free scent until their first sale)
 *   Share Key invitee:  1 Create Your Profile → 2 link and code → 3 scent (optional) → Home
 * The word (link + code) is made as the Key is claimed, so the first screen already works.
 */
export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string; err?: string; change?: string }> }) {
  const sp = await searchParams;
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  let member = await getMemberForUser(user);
  if (member && member.status !== "onboarding") redirect("/key");
  let inviteToken: string | null = null;
  if (!member) {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (!isWellFormedToken(token)) redirect("/key/apply?err=invite");
    // A member's Key (even one presented before Dec 9 2026) asks David first: back to its "Request my Key" page.
    if (needsRequest(await getInviteByToken(token).catch(() => null))) redirect(`/key/i/${token}`);
    inviteToken = token;
  }
  // Approved from the waitlist? The application already gave us their handle, so "Create Your
  // Profile" is skipped: the handle is saved for them, the Key is claimed and the word made now.
  // A member's Share Key invite carries nothing and starts on "Create Your Profile".
  const applied = await (member ? applicationForInvite({ inviteId: member.inviteId }) : inviteToken ? applicationForInvite({ token: inviteToken, mustBeOpen: true }) : null);
  const seed = memberSeedFromApplication(applied);
  if (seed && !member && inviteToken) {
    const res = await claimKeyWithLink({ token: inviteToken, clerkUserId: user.userId, email: user.email, name: user.name });
    member = res.ok ? res.member : await getMemberByClerkId(user.userId);
    if (!member) redirect(`/key/apply?err=${res.ok ? "invite" : res.reason}`);
  } else if (seed && member && member.onboardingStep < 2 && !member.tiktokHandle && !member.igHandle) {
    await updateMember(member.id, seed);
    member = { ...member, ...seed };
  }
  // Link first: anyone past their handles gets their word now (an earlier try may have missed).
  if (member) member = await ensureMemberLink(member);
  const maxStep = Math.min(member?.onboardingStep ?? 1, ONBOARDING_STEP.scent);
  const nav = onboardingSteps({ skipsProfile: Boolean(seed), skipsScent: !onboardingHasScent(member) }, Math.min(Math.max(Number(sp.step) || maxStep, 1), maxStep));
  const step = nav.step;
  const err = sp.err ? ERR[sp.err] ?? decodeURIComponent(sp.err) : null;
  // Sent back from the scent form: what they typed comes back (a short-lived cookie, this member only).
  const draft = member && isShipDraftError(sp.err) ? decodeShipDraft((await cookies()).get(SHIP_DRAFT_COOKIE)?.value, member.id) : null;
  const ship = shipForForm((member?.shipTo ?? {}) as Record<string, string | null>, draft);
  const counter = (light?: boolean) => <Cap style={light ? { color: "#b3a998" } : undefined} className={light ? undefined : "k-mute"}>Step {nav.shown} of {nav.of}</Cap>;

  /* ------------------------------------------- step 2 · Here's your link and code */
  if (step === ONBOARDING_STEP.link && member) {
    const link = await mainLink(member);
    const word = member.vanity;
    const [qr, army] = await Promise.all([word ? qrSvg(fullLink(word), { dark: "#1a1714" }) : Promise.resolve(""), activeMemberCount()]);
    const no = memberNoLabel(member.memberNo);
    return (
      <KeyShell nav={false} background={heroGradient(133, [219, 328, 414, 489, 554])}>
        <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
          <div className="flex items-center justify-between">
            {nav.first ? <span style={{ width: 44, height: 44 }} /> : <BackLink href="/key/onboarding?step=1" light />}
            {counter(true)}
          </div>
          <div className="flex flex-col text-center" style={{ gap: 6 }}>
            <Cap gold style={{ fontSize: 11 }}>
              You&apos;re in · Member No. {no}
            </Cap>
            <h1 className="k-ser" style={{ fontSize: 46, lineHeight: "48px" }}>
              Here&apos;s your link <span className="k-it">and code.</span>
            </h1>
          </div>
          {err && <Notice tone="warn">{err}</Notice>}
          {word && link ? (
            <div id="ob-link" className="flex flex-col" style={{ gap: 12, padding: 14, border: "1px solid rgba(230,199,128,.35)", borderRadius: 18, background: "rgba(11,10,9,.32)" }}>
              <div className="flex flex-col" style={{ gap: 8 }}>
                <div className="flex items-baseline justify-between" style={{ gap: 10 }}>
                  <Cap style={{ color: "#b3a998" }}>Link</Cap>
                  <span className="k-mono" style={{ fontSize: 14, letterSpacing: ".04em", color: "#f2e8d5", overflowWrap: "anywhere", textAlign: "right" }}>
                    <LinkText link={displayLink(word)} />
                  </span>
                </div>
                <div className="flex items-baseline justify-between" style={{ gap: 10 }}>
                  <Cap style={{ color: "#b3a998" }}>Code</Cap>
                  <span className="k-mono k-goldt" style={{ fontSize: 16, fontWeight: 600, letterSpacing: ".08em", overflowWrap: "anywhere" }}>
                    {link.code}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 13, lineHeight: "18px", color: "#c9bea9" }}>
                Share either one. Your followers get{" "}
                <span className="k-goldt" style={{ fontWeight: 600 }}>
                  {shopperOfferLabel(link)}
                </span>
                .
              </div>
              <div className="grid grid-cols-2" style={{ gap: 8 }}>
                <CopyButton text={fullLink(word)} label="Copy link" className="k-gold" style={{ height: 50, border: 0, borderRadius: 9999, fontSize: 15, fontWeight: 600, cursor: "pointer" }} />
                <CopyButton text={link.code} label="Copy code" style={{ height: 50, border: "1px solid rgba(230,199,128,.6)", borderRadius: 9999, background: "transparent", color: "#f2e8d5", fontSize: 15, fontWeight: 600, cursor: "pointer" }} />
              </div>
            </div>
          ) : null}

          {word && (
            <div style={{ position: "relative", height: 410, width: 342, alignSelf: "center" }}>
              <div style={{ position: "absolute", left: 60, top: 0 }}>
                <div className="flex flex-col items-center">
                  <div className="k-glow" style={{ lineHeight: 0 }}>
                    <GoldKey width={100} engraved={`/${word}`} id="kc" vertical />
                  </div>
                  <div aria-hidden="true" style={{ height: 118, overflow: "hidden", marginTop: 6, lineHeight: 0 }}>
                    <div style={{ transform: "scaleY(-1)", opacity: 0.3, WebkitMaskImage: "linear-gradient(to top, #000, transparent 45%)", maskImage: "linear-gradient(to top, #000, transparent 45%)", lineHeight: 0 }}>
                      <GoldKey width={100} engraved={`/${word}`} id="kcr" vertical decorative />
                    </div>
                  </div>
                </div>
              </div>
              <div aria-hidden="true" style={{ position: "absolute", left: 152, top: 50, width: 116, height: 1.5, background: "linear-gradient(90deg,#e8cd8a,#9c7633)", transform: "rotate(16deg)", transformOrigin: "left center" }} />
              <div className="flex flex-col items-center" style={{ position: "absolute", left: 204, top: 76, width: 126, boxSizing: "border-box", padding: "26px 12px 14px", background: "#ece6dc", color: "#1a1714", borderRadius: 12, transform: "rotate(5deg)", boxShadow: "0 14px 24px rgba(0,0,0,.28)", gap: 8 }}>
                <div aria-hidden="true" style={{ position: "absolute", left: 56, top: 9, width: 12, height: 12, borderRadius: 9999, background: "#d9d2c7", boxShadow: "inset 0 0 0 2px #b48a3e" }} />
                <div id="key-qr" role="img" aria-label={`QR code for ${displayLink(word)}`} style={{ width: 90, height: 90, lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: qr }} />
                <div className="text-center" style={{ fontSize: 10, lineHeight: "13px", color: "#4f4840", overflowWrap: "anywhere" }}>
                  {KEY_CONFIG.storefrontHost.replace(".com", "")}
                  <br />
                  .com/{word}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col" style={{ color: "#1a1714", gap: 14 }}>
            <div className="k-ser text-center" style={{ fontSize: 28, lineHeight: "32px" }}>
              You&apos;re in <span className="k-it">the Creator Army.</span>
              <div style={{ fontFamily: "Geist, sans-serif", fontSize: 13, lineHeight: "18px", color: "#4f4840", paddingTop: 4 }}>
                {(army + 1).toLocaleString("en-US")} {army + 1 === 1 ? "member" : "members"}
              </div>
            </div>
            {nav.first && <TwoWayDeal trial={member.vip === false} />}
            {word && (
              <div className="flex" style={{ gap: 10 }}>
                <SaveQrButton targetId="key-qr" filename={`lbh-key-${word}.svg`} />
              </div>
            )}
            <details open={Boolean(sp.change) || !word}>
              <summary className="text-center" style={{ fontSize: 13, color: "#4f4840", textDecoration: "underline", textUnderlineOffset: 3, minHeight: 32 }}>
                {word ? "Want a different word?" : "Pick your word"}
              </summary>
              <form action={changeWordAction} className="flex" style={{ gap: 8, paddingTop: 8 }}>
                <label className="k-sr" htmlFor="word">
                  Your word
                </label>
                <input id="word" name="word" className="k-input" defaultValue={word ?? ""} placeholder="jules" autoCapitalize="none" autoCorrect="off" pattern="[A-Za-z]{3,20}" title="3 to 20 letters" required />
                <button type="submit" className="k-pill k-pill-sm" style={{ height: 48, flexShrink: 0 }}>
                  Save
                </button>
              </form>
              <p style={{ fontSize: 12, color: "#4f4840", paddingTop: 6 }}>Letters only. {link?.carriedFrom ? `It becomes your link. Your code stays ${link.code}.` : "It becomes your link and your code."} You can&apos;t change it after you enter the House.</p>
            </details>
            <div className="flex items-center justify-center" style={{ gap: 6, fontSize: 12, color: "#4f4840" }}>
              <InfoDot />{" "}
              <Link href="/key/details" className="k-u flex items-center" style={{ minHeight: 32 }}>
                Terms apply
              </Link>
            </div>
          </div>
          <form action={onboardCodeAction} style={{ marginTop: "auto" }}>
            <button type="submit" className="k-pill" disabled={!word}>
              {nav.last ? "Enter the House" : "Continue"}
            </button>
          </form>
        </main>
      </KeyShell>
    );
  }

  /* ------------------------------------- step 3 · Pick your scent (optional) */
  if (step === ONBOARDING_STEP.scent && member) {
    const [scents, ship2] = await Promise.all([getMonthScents(), getShipRequests(member.id)]);
    const back = <BackLink href="/key/onboarding?step=2" />;
    // Already picked (they came Back): the pick stands and is shown as it is. Switching goes through Laurel Bath House.
    const mine = ship2.scent && ship2.scent.status !== "cancelled" ? ship2.scent : null;
    if (mine) {
      const shot = findMonthScent(scents, mine.scent)?.image;
      const reach = scentReachOut(member.memberNo);
      return (
        <KeyShell nav={false}>
          <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18 }}>
            <div className="flex items-center justify-between">
              {back}
              {counter()}
            </div>
            <Steps step={nav.shown} of={nav.of} />
            <div className="flex flex-col" style={{ gap: 6 }}>
              <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "44px" }}>
                Your <span className="k-it">scent.</span>
              </h1>
              <p style={{ fontSize: 16, lineHeight: "22px", color: "#3a342d" }}>On the House. {mine.status === "sent" ? "We sent it." : "We'll send it."}</p>
            </div>
            {err && <Notice tone="warn">{err}</Notice>}
            <div className="flex items-center" style={{ gap: 14, background: "#ece6dc", borderRadius: 20, padding: "14px 16px" }}>
              {shot && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="p-thumb" src={shot} alt="" width={64} height={64} />
              )}
              <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span className="k-ser k-it" style={{ fontSize: 24, lineHeight: "28px" }}>{mine.scent}</span>
                <span style={{ fontSize: 13, color: "#4f4840" }}>{mine.status === "sent" ? "Sent" : "On its way"}</span>
              </span>
              <Chk label="Picked" />
            </div>
            {mine.status !== "sent" && (
              <p style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
                {reach.line}{" "}
                <a href={reach.href} className="k-u" style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                  {reach.email}
                </a>
              </p>
            )}
            <form action={onboardScentAction} style={{ marginTop: "auto" }}>
              <input type="hidden" name="skip" value="1" />
              <button type="submit" className="k-pill">
                Enter the House
              </button>
            </form>
          </main>
        </KeyShell>
      );
    }
    // What they tapped before the form came back.
    const picked = findMonthScent(scents, draft?.scent)?.name ?? null;
    return (
      <KeyShell nav={false}>
        <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18 }}>
          <div className="flex items-center justify-between">
            {back}
            {counter()}
          </div>
          <Steps step={nav.shown} of={nav.of} />
          <div className="flex flex-col" style={{ gap: 6 }}>
            <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "44px" }}>
              Pick your <span className="k-it">scent.</span>
            </h1>
            <p style={{ fontSize: 16, lineHeight: "22px", color: "#3a342d" }}>On the House. We&apos;ll send it. Optional: your link already works.</p>
          </div>
          {err && <Notice tone="warn">{err}</Notice>}
          <form action={onboardScentAction} className="flex flex-1 flex-col" style={{ gap: 16 }}>
            <ScentCards scents={scents} picked={picked} required />
            <ShipToBlock ship={ship} memberName={member.name} note="US addresses only for now. We ship within a few days." required />
            <div className="flex flex-col" style={{ marginTop: "auto", gap: 10 }}>
              <button type="submit" className="k-pill">
                Send my scent
              </button>
              {/* A real button: one tap, no fields needed (formNoValidate skips the required boxes). */}
              <button type="submit" name="skip" value="1" formNoValidate className="k-pill k-ghost" id="ob-skip">
                {KEY_CONFIG.onboardingCopy.skipScent}
              </button>
              <p className="text-center" style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>
                {KEY_CONFIG.onboardingCopy.skipScentNote}
              </p>
            </div>
          </form>
        </main>
      </KeyShell>
    );
  }

  /* ------------------------------------------- step 1 · Create Your Profile */
  const display = member?.name ?? user.name;
  // An application with an email but no handle still lands here; anything it did give is filled in.
  const boxes = onboardingHandleFields(member, applied);
  const recognised = boxes.tiktok.fromApplication || boxes.instagram.fromApplication;
  return (
    <KeyShell nav={false}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 16 }}>
        <div className="flex items-center justify-between">
          <span style={{ width: 44, height: 44 }} />
          {counter()}
        </div>
        <Steps step={nav.shown} of={nav.of} />
        <TwoWayDeal trial={member?.vip === false} />
        <div className="flex flex-col" style={{ gap: 8 }}>
          <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "44px" }}>
            Create Your Profile
          </h1>
          <p style={{ fontSize: 15, lineHeight: "22px", color: "#3a342d" }}>{recognised ? "We kept the handle from your application. Add the other one if you have it." : "Add your handles. We read the rest."} This is how you get on the PR list.</p>
        </div>
        {err && <Notice tone="warn">{err}</Notice>}
        <form action={onboardHandlesAction} className="flex flex-1 flex-col" style={{ gap: 16 }}>
          <div className="flex flex-col" style={{ gap: 10 }}>
            {(
              [
                ["tiktok", "TikTok", boxes.tiktok],
                ["instagram", "Instagram", boxes.instagram],
              ] as const
            ).map(([name, label, box]) => (
              <label key={name} className="k-cap k-label">
                {label}
                {box.optional ? " (optional)" : ""}
                <input className="k-input" type="text" name={name} placeholder="@yourhandle" defaultValue={box.value} autoCapitalize="none" autoCorrect="off" />
                {box.fromApplication && (
                  <span style={{ color: "#8a6420" }}>
                    <span aria-hidden="true">✓ </span>From your application
                  </span>
                )}
              </label>
            ))}
          </div>
          <div className="flex flex-col" style={{ background: "#ece6dc", borderRadius: 20, padding: 18, gap: 14 }}>
            <div className="flex items-center" style={{ gap: 12 }}>
              <div className="k-ser k-it flex items-center justify-center" style={{ width: 48, height: 48, borderRadius: 9999, background: "#0b0a09", color: "#e6c780", fontSize: 24, flexShrink: 0 }}>
                {(display ?? user.email ?? "L")[0].toUpperCase()}
              </div>
              <div className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{display ?? "You"}</div>
                <div style={{ fontSize: 12, color: "#4f4840", overflow: "hidden", textOverflow: "ellipsis" }}>{user.email}</div>
              </div>
              <Chk label="Email verified" />
            </div>
            <div className="grid grid-cols-2" style={{ gap: "12px 10px", borderTop: "1px solid #cfc6b8", paddingTop: 12 }}>
              {[
                ["We look at", "Real comments"],
                ["And", "Steady growth"],
                ["Buyers", "Link sales before"],
                ["Near Ulta", "Helps, not required"],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col" style={{ gap: 2 }}>
                  <span className="k-cap k-cap-b">{k}</span>
                  <span style={{ fontSize: 13 }}>{v}</span>
                </div>
              ))}
            </div>
          </div>
          <button type="submit" className="k-pill" style={{ marginTop: "auto" }}>
            That&apos;s me
          </button>
        </form>
      </main>
    </KeyShell>
  );
}
