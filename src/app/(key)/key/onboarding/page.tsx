import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BackLink, Cap, Chk, GoldKey, InfoDot, KeyShell, LinkText, Notice, Steps, heroGradient } from "@/components/key/key-ui";
import { CopyButton, SaveQrButton } from "@/components/key/key-client";
import { GiftKeyPoints } from "@/components/key/gift-key-points";
import { KEY_CONFIG } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { isWellFormedToken } from "@/lib/key/invites";
import { qrSvg } from "@/lib/key/qr";
import { memberSeedFromApplication, onboardingHandleFields, onboardingSteps } from "@/lib/key/approval";
import { getKeyUser, INVITE_COOKIE } from "@/lib/key/session";
import { activeMemberCount, applicationForInvite, claimInviteAndCreateMember, getGiftBox, getMemberByClerkId, mainLink, memberNoLabel, updateMember } from "@/lib/key/service";
import { displayLink, fullLink } from "@/lib/key/vanity";
import { memberRates } from "@/lib/key/rates";
import { shopperOfferLabel } from "@/lib/key/prebuilt";
import { changeWordAction, finishOnboardingAction, onboardGiftBoxAction, onboardHandlesAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  handle: "Add at least one handle.",
  address: "We need a full ship-to address to send the box.",
  word: "We couldn't set up your code automatically. Pick a word below.",
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string; err?: string; change?: string }> }) {
  const sp = await searchParams;
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  let member = await getMemberByClerkId(user.userId);
  if (member && member.status !== "onboarding") redirect("/key");
  let inviteToken: string | null = null;
  if (!member) {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (!isWellFormedToken(token)) redirect("/key/apply?err=invite");
    inviteToken = token;
  }
  // Approved from the waitlist? The application already gave us their handle, so "Create Your
  // Profile" is skipped: the handle is saved for them and they start on the gift box (two steps).
  // A member's Share Key invite carries nothing and keeps all three steps.
  const applied = await (member ? applicationForInvite({ inviteId: member.inviteId }) : inviteToken ? applicationForInvite({ token: inviteToken, mustBeOpen: true }) : null);
  const seed = memberSeedFromApplication(applied);
  if (seed && !member && inviteToken) {
    const res = await claimInviteAndCreateMember({ token: inviteToken, clerkUserId: user.userId, email: user.email, name: user.name });
    member = res.ok ? res.member : await getMemberByClerkId(user.userId);
    if (!member) redirect(`/key/apply?err=${res.ok ? "invite" : res.reason}`);
  } else if (seed && member && member.onboardingStep < 2 && !member.tiktokHandle && !member.igHandle) {
    await updateMember(member.id, seed);
    member = { ...member, ...seed };
  }
  const maxStep = Math.min(member?.onboardingStep ?? 1, 3);
  const nav = onboardingSteps(Boolean(seed), Math.min(Math.max(Number(sp.step) || maxStep, 1), maxStep));
  const step = nav.step;
  const err = sp.err ? ERR[sp.err] ?? decodeURIComponent(sp.err) : null;
  const ship = (member?.shipTo ?? {}) as Record<string, string | null>;

  /* ------------------------------------------------ step 3 · Here's your Code */
  if (step === 3 && member) {
    const link = await mainLink(member);
    const word = member.vanity;
    const [qr, army] = await Promise.all([word ? qrSvg(fullLink(word), { dark: "#1a1714" }) : Promise.resolve(""), activeMemberCount()]);
    const no = memberNoLabel(member.memberNo);
    return (
      <KeyShell nav={false} background={heroGradient(133, [219, 328, 414, 489, 554])}>
        <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
          <div className="flex items-center justify-between">
            <BackLink href="/key/onboarding?step=2" light />
            <Cap style={{ color: "#b3a998" }}>Step {nav.shown} of {nav.of}</Cap>
          </div>
          <div className="flex flex-col text-center" style={{ gap: 6 }}>
            <Cap gold style={{ fontSize: 11 }}>
              You&apos;re in · Member No. {no}
            </Cap>
            <h1 className="k-ser" style={{ fontSize: 50, lineHeight: "50px" }}>
              Here&apos;s <span className="k-it">your Code.</span>
            </h1>
          </div>
          {err && <Notice tone="warn">{err}</Notice>}
          {word && link ? (
            <div className="flex flex-col" style={{ gap: 10, padding: 14, border: "1px solid rgba(230,199,128,.35)", borderRadius: 18, background: "rgba(11,10,9,.32)" }}>
              <div className="flex flex-wrap items-baseline justify-between" style={{ gap: "4px 10px" }}>
                <span className="k-mono" style={{ fontSize: 14, letterSpacing: ".04em", color: "#f2e8d5", overflowWrap: "anywhere" }}>
                  <LinkText link={displayLink(word)} />
                </span>
                <Cap gold className="k-cap-b" style={{ overflowWrap: "anywhere" }}>
                  Code {link.code}
                </Cap>
              </div>
              <div style={{ fontSize: 13, lineHeight: "18px", color: "#c9bea9" }}>
                Your followers get{" "}
                <span className="k-goldt" style={{ fontWeight: 600 }}>
                  {shopperOfferLabel(link)}
                </span>
                .
              </div>
              <CopyButton text={fullLink(word)} label="Copy my link" className="k-gold" style={{ height: 50, border: 0, borderRadius: 9999, fontSize: 15, fontWeight: 600, cursor: "pointer" }} />
            </div>
          ) : null}

          {word && (
            <div style={{ position: "relative", height: 410, width: 342, alignSelf: "center" }}>
              <div style={{ position: "absolute", left: 60, top: 0 }}>
                <div className="flex flex-col items-center">
                  <div className="k-glow" style={{ lineHeight: 0 }}>
                    <GoldKey width={100} no={no} engraved={`/${word}`} id="kc" vertical />
                  </div>
                  <div aria-hidden="true" style={{ height: 118, overflow: "hidden", marginTop: 6, lineHeight: 0 }}>
                    <div style={{ transform: "scaleY(-1)", opacity: 0.3, WebkitMaskImage: "linear-gradient(to top, #000, transparent 45%)", maskImage: "linear-gradient(to top, #000, transparent 45%)", lineHeight: 0 }}>
                      <GoldKey width={100} no={no} engraved={`/${word}`} id="kcr" vertical decorative />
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
            </div>
            <div className="grid grid-cols-2" style={{ borderTop: "1px solid #1a1714", paddingTop: 12, gap: 10 }}>
              <div className="flex flex-col" style={{ gap: 3 }}>
                <span className="k-cap k-cap-b">Member</span>
                <span style={{ fontSize: 13 }}>No. {no}</span>
              </div>
              <div className="flex flex-col" style={{ gap: 3 }}>
                <span className="k-cap k-cap-b">Army</span>
                <span style={{ fontSize: 13 }}>{(army + 1).toLocaleString("en-US")} {army + 1 === 1 ? "member" : "members"}</span>
              </div>
            </div>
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
              <p style={{ fontSize: 12, color: "#4f4840", paddingTop: 6 }}>Letters only. It becomes your link and your code. You can&apos;t change it after you enter.</p>
            </details>
            <div className="flex items-center justify-center" style={{ gap: 6, fontSize: 12, color: "#4f4840" }}>
              <InfoDot />{" "}
              <Link href="/key/details" className="k-u flex items-center" style={{ minHeight: 32 }}>
                Terms apply
              </Link>
            </div>
          </div>
          <form action={finishOnboardingAction} style={{ marginTop: "auto" }}>
            <button type="submit" className="k-pill" disabled={!word}>
              Enter the House
            </button>
          </form>
        </main>
      </KeyShell>
    );
  }

  /* ------------------------------------------------------ step 2 · gift box */
  if (step === 2 && member) {
    const existing = await getGiftBox(member.id);
    const hasAddress = Boolean(ship.address1 && ship.city && ship.zip);
    return (
      <KeyShell nav={false}>
        <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 20 }}>
          <div className="flex items-center justify-between">
            {nav.first ? <span style={{ width: 44, height: 44 }} /> : <BackLink href="/key/onboarding?step=1" />}
            <Cap className="k-mute">Step {nav.shown} of {nav.of}</Cap>
          </div>
          <Steps step={nav.shown} of={nav.of} />
          <div className="flex flex-col" style={{ gap: 8 }}>
            <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "44px" }}>
              Your <span className="k-it">gift box.</span>
            </h1>
            <p style={{ fontSize: 15, lineHeight: "22px", color: "#3a342d" }}>A welcome gift, on the House. Want it, or skip for now?</p>
          </div>
          <div style={{ background: "#ece6dc", borderRadius: 20, overflow: "hidden" }}>
            <Image src={KEY_CONFIG.giftBox.image} alt="LBH Traveler Gift Box: five traveler sprays and one stick fragrance" width={700} height={700} priority style={{ display: "block", width: "100%", height: 230, objectFit: "cover", objectPosition: "center 60%" }} />
            <div className="flex flex-col" style={{ padding: "14px 18px 16px", gap: 4 }}>
              <div className="k-ser k-it" style={{ fontSize: 24, lineHeight: "26px" }}>
                {KEY_CONFIG.giftBox.displayName}
              </div>
              <div style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>{KEY_CONFIG.giftBox.contents}. Try the whole lineup, find the one you&apos;d wear on camera.</div>
            </div>
          </div>
          <GiftKeyPoints rates={memberRates(member)} />
          {err && <Notice tone="warn">{err}</Notice>}
          <form action={onboardGiftBoxAction} className="k-box-form flex flex-1 flex-col" style={{ gap: 20 }}>
            <div role="radiogroup" aria-label="Gift box choice" className="grid grid-cols-2" style={{ gap: 10 }}>
              <label style={{ display: "block" }}>
                <input id="box-yes" className="k-sr" type="radio" name="box" value="yes" defaultChecked />
                <span className="k-choice">Send me the box</span>
              </label>
              <label style={{ display: "block" }}>
                <input id="box-no" className="k-sr" type="radio" name="box" value="no" />
                <span className="k-choice">Skip for now</span>
              </label>
            </div>
            <div className="k-skip-note text-center" style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
              No problem. You can ask for it later from My Card.
            </div>
            <div className="k-ship flex flex-col" style={{ background: "#ece6dc", borderRadius: 20, padding: "16px 18px", gap: 10 }}>
              <div className="flex items-center justify-between" style={{ minHeight: 28 }}>
                <span className="k-cap k-cap-b">Ship to</span>
                {existing && <span style={{ fontSize: 12, color: "#4f4840" }}>Box already requested</span>}
              </div>
              {hasAddress && (
                <div className="flex items-center justify-between" style={{ gap: 10 }}>
                  <div style={{ fontSize: 15, lineHeight: "22px" }}>
                    {ship.name}
                    <br />
                    {ship.address1}
                    {ship.address2 ? `, ${ship.address2}` : ""}
                    <br />
                    {ship.city}, {ship.province} {ship.zip}
                  </div>
                  <Chk label="On file" />
                </div>
              )}
              <details open={!hasAddress}>
                <summary style={{ color: "#8a6420", fontSize: 14, fontWeight: 600, minHeight: 32, display: hasAddress ? "block" : "none" }}>Edit</summary>
                <div className="flex flex-col" style={{ gap: 8, paddingTop: 4 }}>
                  <label className="k-cap k-label">
                    Full name
                    <input className="k-input" name="shipName" defaultValue={ship.name ?? member.name ?? ""} autoComplete="name" />
                  </label>
                  <label className="k-cap k-label">
                    Street address
                    <input className="k-input" name="address1" defaultValue={ship.address1 ?? ""} autoComplete="address-line1" />
                  </label>
                  <label className="k-cap k-label">
                    Apt, suite (optional)
                    <input className="k-input" name="address2" defaultValue={ship.address2 ?? ""} autoComplete="address-line2" />
                  </label>
                  <label className="k-cap k-label">
                    City
                    <input className="k-input" name="city" defaultValue={ship.city ?? ""} autoComplete="address-level2" />
                  </label>
                  <div className="grid grid-cols-2" style={{ gap: 8 }}>
                    <label className="k-cap k-label">
                      State
                      <input className="k-input" name="province" defaultValue={ship.province ?? ""} autoComplete="address-level1" maxLength={2} />
                    </label>
                    <label className="k-cap k-label">
                      ZIP
                      <input className="k-input" name="zip" defaultValue={ship.zip ?? ""} autoComplete="postal-code" inputMode="numeric" />
                    </label>
                  </div>
                  <input type="hidden" name="country" value={ship.country ?? "US"} />
                </div>
              </details>
              <div style={{ fontSize: 12, color: "#4f4840" }}>US addresses only for now. We ship within a few days.</div>
            </div>
            <button type="submit" className="k-pill" style={{ marginTop: "auto" }}>
              Continue
            </button>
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
          <Cap className="k-mute">Step 1 of 3</Cap>
        </div>
        <Steps step={1} />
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
