import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Cap, GoldKey, KeyShell, Notice } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { isWellFormedToken } from "@/lib/key/invites";
import { qrSvg } from "@/lib/key/qr";
import { getKeyUser, INVITE_COOKIE } from "@/lib/key/session";
import { getMemberByClerkId } from "@/lib/key/service";
import { codeFor, displayLink, fullLink } from "@/lib/key/vanity";
import { finishOnboardingAction, onboardHandlesAction, onboardScentAction, onboardVanityAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  handle: "Add at least one handle.",
  scent: "Pick your scent.",
  address: "We need a full ship-to address for your bottle.",
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string; err?: string }> }) {
  const sp = await searchParams;
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  const member = await getMemberByClerkId(user.userId);
  if (member && member.status !== "onboarding") redirect("/key");
  if (!member) {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (!isWellFormedToken(token)) redirect("/key/apply?err=invite");
  }
  const maxStep = member?.onboardingStep ?? 1;
  const step = Math.min(Math.max(Number(sp.step) || maxStep, 1), maxStep);
  const err = sp.err ? ERR[sp.err] ?? decodeURIComponent(sp.err) : null;
  const ship = (member?.shipTo ?? {}) as Record<string, string | null>;

  return (
    <KeyShell nav={false}>
      <main className="flex min-h-screen flex-col gap-6 px-6 pb-10 pt-8">
        <div className="flex items-center justify-between">
          <Cap className="k-mute">Step {step} of 3</Cap>
          <div className="flex gap-1.5" aria-hidden="true">
            {[1, 2, 3].map((i) => (
              <span key={i} className={i <= step ? "k-gold" : ""} style={{ width: 28, height: 4, borderRadius: 9999, background: i <= step ? undefined : "#c4b9a8" }} />
            ))}
          </div>
        </div>
        {err && <Notice>{err}</Notice>}

        {step === 1 && (
          <form action={onboardHandlesAction} className="flex flex-col gap-4">
            <h1 className="k-ser text-[44px] leading-[46px] italic">Where do you post?</h1>
            <p className="text-[15px]">We match your posts and sales to these. You can change them later.</p>
            <label className="flex flex-col gap-1.5">
              <Cap>TikTok</Cap>
              <input className="k-input" name="tiktok" placeholder="@yourhandle" defaultValue={member?.tiktokHandle ?? ""} />
            </label>
            <label className="flex flex-col gap-1.5">
              <Cap>Instagram</Cap>
              <input className="k-input" name="instagram" placeholder="@yourhandle" defaultValue={member?.igHandle ?? ""} />
            </label>
            <button className="k-pill mt-4" type="submit">
              Next
            </button>
          </form>
        )}

        {step === 2 && (
          <form action={onboardScentAction} className="flex flex-col gap-4">
            <h1 className="k-ser text-[44px] leading-[46px] italic">Pick your scent.</h1>
            <p className="text-[15px]">Your first bottle is on us. Where should it go?</p>
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="sr-only">Scent</legend>
              {KEY_CONFIG.scents.map((sc) => (
                <label key={sc} className="k-card flex cursor-pointer items-center gap-2 text-[14px] font-medium has-[:checked]:outline has-[:checked]:outline-2 has-[:checked]:outline-[#8a6420]">
                  <input type="radio" name="scent" value={sc} defaultChecked={member?.scentPick === sc} required />
                  <span className="k-ser text-[20px] italic">{sc}</span>
                </label>
              ))}
            </fieldset>
            <Cap className="mt-2">Ship to</Cap>
            <input className="k-input" name="shipName" placeholder="Full name" autoComplete="name" defaultValue={ship.name ?? member?.name ?? ""} />
            <input className="k-input" name="address1" placeholder="Street address" autoComplete="address-line1" required defaultValue={ship.address1 ?? ""} />
            <input className="k-input" name="address2" placeholder="Apt, suite (optional)" autoComplete="address-line2" defaultValue={ship.address2 ?? ""} />
            <div className="grid grid-cols-2 gap-2">
              <input className="k-input" name="city" placeholder="City" autoComplete="address-level2" required defaultValue={ship.city ?? ""} />
              <input className="k-input" name="province" placeholder="State" autoComplete="address-level1" defaultValue={ship.province ?? ""} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className="k-input" name="zip" placeholder="ZIP" autoComplete="postal-code" required defaultValue={ship.zip ?? ""} />
              <input className="k-input" name="country" placeholder="Country" autoComplete="country" defaultValue={ship.country ?? "US"} />
            </div>
            <button className="k-pill mt-4" type="submit">
              Next
            </button>
          </form>
        )}

        {step === 3 && member && !member.vanity && (
          <form action={onboardVanityAction} className="flex flex-col gap-4">
            <h1 className="k-ser text-[44px] leading-[46px] italic">Choose your word.</h1>
            <p className="text-[15px]">It becomes your link and your code. Short and yours.</p>
            <div className="flex items-center gap-1 text-[15px]">
              <span className="k-mute">{KEY_CONFIG.storefrontHost}/</span>
              <input className="k-input" name="word" placeholder="jules" required minLength={3} maxLength={20} pattern="[A-Za-z][A-Za-z0-9]{2,19}" />
            </div>
            <button className="k-pill mt-4" type="submit">
              Make my Code
            </button>
          </form>
        )}

        {step === 3 && member?.vanity && <KeyCardReveal word={member.vanity} memberNo={member.memberNo} />}
      </main>
    </KeyShell>
  );
}

async function KeyCardReveal({ word, memberNo }: { word: string; memberNo: number }) {
  const svg = await qrSvg(fullLink(word));
  const pct = `${Math.round(KEY_CONFIG.shopperDiscountRate * 100)}%`;
  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Cap gold>You&apos;re in · Member No. {String(memberNo).padStart(4, "0")}</Cap>
        <h1 className="k-ser text-[48px] leading-[50px] italic">Here&apos;s your Code.</h1>
      </div>
      <div className="k-dark flex flex-col items-center gap-4">
        <GoldKey width={260} no={memberNo} id="kc" />
        <div className="rounded-2xl bg-[#f4efe8] p-3" style={{ width: 168, height: 168 }} aria-label={`QR code for ${displayLink(word)}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="text-center">
          <div className="text-[17px] font-semibold">{displayLink(word)}</div>
          <div className="k-cap mt-1" style={{ color: "#e6c780" }}>
            Code {codeFor(word)}
          </div>
        </div>
      </div>
      <p className="text-[14px]">
        Anyone who uses your link or code gets <b>{pct} off</b>. You get paid on every sale.
      </p>
      <CopyButton text={fullLink(word)} label="Copy my link" />
      <a
        className="k-pill k-ghost"
        download={`lbh-${word}-qr.svg`}
        href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      >
        Save tag QR
      </a>
      <form action={finishOnboardingAction}>
        <button className="k-pill" type="submit">
          Enter the House
        </button>
      </form>
    </section>
  );
}
