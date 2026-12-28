import "./apply.css";
import Link from "next/link";
import Script from "next/script";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { BigWinStamp, Cap, Chk, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { IconBanknote, IconBottle, IconClock, IconMail, IconVideo, KeyIconDefs } from "@/components/key/key-icons";
import { LongTermBlock, MemberBenefits } from "@/components/key/filter-parts";
import { KEY_CONFIG } from "@/lib/key/config";
import { dollars, replyLine, trialBuyOptions, trialCodeMissingLine, trialLinkView, trialShopUrl, withRate } from "@/lib/key/filter";
import { trialLinkByToken } from "@/lib/key/filter-service";
import { isWellFormedToken } from "@/lib/key/invites";
import { pathFigures } from "@/lib/key/path";
import { waitlistCount } from "@/lib/key/service";
import { applyAction } from "../actions";
import { cookies } from "next/headers";
import { formSecret, HONEYPOT_FIELD, LEAD_COOKIE, leadTicketOk, signFormStamp, STAMP_FIELD, TURNSTILE_SCRIPT, turnstileKeys } from "@/lib/key/spam";

/** DAVID'S DECISION (Dec 8 2026): the four call-outs on the apply page. */
const CALLOUTS = KEY_CONFIG.apply.callouts;
import { ApplyPixel } from "./apply-pixel";
import { ApplySubmit, ShrinkUploads } from "./apply-form-client";
import { HandleSniffer } from "./handle-sniffer";
import { MemberBanner } from "./member-banner";
import { ProofGuard } from "./proof-guard";
import { TrialBuy } from "./trial-buy";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  handle: "Add your TikTok or Instagram handle.",
  email: "Add an email so we can send your Key.",
  invite: "You need a Key to get in. Leave your handle and we'll take a look.",
  used: "That Key has already been used.",
  expired: "That Key expired. Leave your handle and we'll take a look.",
  not_found: "We couldn't find that Key.",
  revoked: "That Key was taken back.",
  agree: "Tick \u201cI'm here to grow together\u201d to apply.",
  proof_sale: "Step 1: paste a post link, add a screenshot, or tick \u201cI don't have this\u201d.",
  proof_lastSale: "Step 2: answer it, or tick \u201cI don't have this\u201d.",
  proof_stats: "Step 3: add a screenshot, or tick \u201cI don't have this\u201d.",
  proof_lastSaleLong: `Step 2: keep it under ${KEY_CONFIG.apply.proofs.lastSale.maxChars} characters.`,
  proof_saleUrl: "Step 1: that post link doesn't look right.",
  proof_none: KEY_CONFIG.apply.proofs.needOne,
  fragrance: KEY_CONFIG.apply.proofs.fragrance.bad,
  upload: "That screenshot is too big or not an image. Try a smaller one.",
};

/** Each proof step needs something in it or its skip box ticked (said on the phone before the page is sent). */
const GUARD = "Add it, or tick \u201cI don't have this\u201d.";

/** What the "you're in line" screen says: first time, applying again, applying after being approved, and after joining. */
const DONE: Record<string, string> = {
  "1": "If it's a fit, your Key lands in your inbox. Check spam too.",
  again: "You were already in line with this email, so we updated your handle. No need to apply again. If it's a fit, a Key lands in your inbox.",
  // PRIVACY: the same words whether or not a send happened (throttled, email off): no code, no link, no detail.
  approved: "This email is already approved. We just sent your Key again. Check your inbox and spam.",
  joined: "You already have a Key. Sign in to open it.",
  // Asked with a member's Key (Dec 9 2026): in line for David, tied to the member who sent it.
  requested: KEY_CONFIG.invites.request.done,
  // PRIVACY: the same words whether that email is in line, in the trial or approved. The Key was not used.
  requestedAlready: "This email already applied, so the Key wasn\u2019t used. Watch your inbox (and spam) for our reply.",
  // PRIVACY: an email that already has a trial. Nothing about that trial (code, link) is shown here.
  already: "You\u2019re already in \u2014 check your inbox (and spam) for your code and link.",
};
/** The "done" screens that mean "already in" (no "what happens next" steps). */
const ALREADY_IN = new Set(["approved", "joined", "already", "requestedAlready"]);

/** The waitlist: "Join the Creator Army." What it is, what you get (three icons), one form, one button. */
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ done?: string; err?: string; t?: string; utm_source?: string; utm_medium?: string; utm_content?: string }> }) {
  const sp = await searchParams;
  let done = sp.done;
  // All three proofs skipped: the trial screen (the link's token says whose; nothing else rides on the URL).
  // Link still works → the trial screen. Link used (account made) → into The Key. Anything else → the
  // neutral "already in" screen, never the waitlist's "You're in line" (trialLinkView, filter.ts).
  if (sp.done === "trial") {
    const link = isWellFormedToken(sp.t) ? await trialLinkByToken(sp.t).catch(() => null) : null;
    const signedIn = link?.state === "used" ? Boolean((await auth().catch(() => null))?.userId) : false;
    const view = trialLinkView(link?.state ?? "not_found", signedIn);
    if (view.show === "buy" && link?.trial) return <TrialScreen code={link.trial.code} token={link.trial.token} />;
    if (view.show === "redirect") redirect(view.to);
    done = "already";
  }
  // "You'll be No. N in line" only when someone is in line already (No. 1 of an empty line reads oddly).
  const waiting = await waitlistCount().catch(() => 0);
  const inLine = waiting + 1;
  const f = pathFigures();
  const pr = KEY_CONFIG.apply.proofs;
  // Meta only hears about the live site, and never about a trial link (sp.t is private).
  const pixelId = process.env.VERCEL_ENV === "production" && !sp.t && sp.utm_source !== "test_dev" ? KEY_CONFIG.apply.metaPixelId : null;
  // Only an accepted application carries a real ticket; held (bot-check) ones look the same but don't count.
  const leadOk = done === "1" && leadTicketOk(formSecret(), (await cookies()).get(LEAD_COOKIE)?.value);
  return (
    <KeyShell nav={false} background={heroGradient(150, [200, 240, 272, 300, 330])}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <MemberBanner />
        {/* Never on the trial screen: its address carries a private link token. */}
        <ApplyPixel pixelId={pixelId} applied={done === "1"} leadOk={leadOk} cookieName={LEAD_COOKIE} />
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>The door</Cap>
        </div>
        <h1 className="k-ser text-center" style={{ fontSize: 48, lineHeight: "48px" }}>
          {done ? (
            <>
              You&apos;re <span className="k-it">{ALREADY_IN.has(done) ? "already in." : "in line."}</span>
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
        {done ? (
          <div className="flex flex-1 flex-col" style={{ color: "#1a1714", gap: 14 }}>
            {!ALREADY_IN.has(done) && (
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
              {DONE[done] ?? DONE["1"]}
            </p>
            {!ALREADY_IN.has(done) && (
              <p className="text-center" style={{ fontSize: 15, lineHeight: "22px", fontWeight: 600, color: "#1a1714", marginTop: -6 }}>
                {replyLine()}
              </p>
            )}
            {done === "joined" ? (
              <Link href="/key/sign-in" className="k-pill" style={{ marginTop: "auto" }}>
                Sign in
              </Link>
            ) : (
              <Link href="/key/details" className="k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 600, marginTop: "auto" }}>
                See the details
              </Link>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col" style={{ gap: 14 }}>
          <LongTermBlock />
          <form action={applyAction} className="flex flex-1 flex-col" style={{ color: "#1a1714", gap: 14 }}>
            <BotChecks />
            <HandleSniffer />
            <ProofGuard message={GUARD} needOne={pr.requireOne ? pr.needOne : null} />
            <AdSourceFields sp={sp} />
            <section aria-labelledby="ca-h" className="flex flex-col" style={{ background: "#ece6dc", borderRadius: 20, padding: "14px 10px 16px", gap: 10 }}>
            <h2 id="ca-h" className="k-cap text-center" style={{ fontSize: 12, letterSpacing: "0.12em", color: "#3a342d" }}>{KEY_CONFIG.apply.calloutsTitle}</h2>
            <ul aria-label="What you get" className="grid grid-cols-2" style={{ margin: 0, padding: 0, listStyle: "none", gap: "14px 8px", textAlign: "center" }}>
              {[
                { ...CALLOUTS.sale, stamp: false },
                { ...CALLOUTS.pot, stamp: false },
                { ...CALLOUTS.video, big: f.videoBonus, stamp: false },
                { ...CALLOUTS.bigWin, stamp: true },
              ].map((b) => (
                <li key={b.big} className="flex flex-col items-center" style={{ gap: 2 }}>
                  <span className="k-ser" style={{ fontSize: 34, lineHeight: "36px", color: "#8a6420" }}>{b.big}</span>
                  <span style={{ fontSize: 14, lineHeight: "18px", fontWeight: 600 }}>{b.small}</span>
                  {b.stamp && <BigWinStamp size="sm" style={{ marginTop: 6 }} />}
                </li>
              ))}
            </ul>
            </section>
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
            <div className="flex flex-col" style={{ gap: 4, paddingTop: 4 }}>
              <h2 className="k-ser" style={{ fontSize: 28, lineHeight: "30px" }}>
                Show us you <span className="k-it">can sell.</span>
              </h2>
              <p style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>{pr.intro}</p>
            </div>
            <label className="k-cap k-label">
              {pr.fragrance.title}
              <span className="f-proof-sub" style={{ textTransform: "none", letterSpacing: 0 }}>{pr.fragrance.sub}</span>
              <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 16 }} type="url" inputMode="url" name="fragranceUrl" placeholder="https://www.tiktok.com/@you/video/…" autoCapitalize="none" autoCorrect="off" required />
            </label>
            <ShrinkUploads maxTotalBytes={pr.maxTotalUploadBytes} tooBig={pr.tooBig} />
            <fieldset className="f-proof">
              <legend>
                <span className="f-proof-h">
                  <span className="f-proof-n">1</span>
                  {pr.sale.title}
                </span>
              </legend>
              <span className="f-proof-sub">{pr.sale.sub}</span>
              <div className="f-fields">
                <label className="k-cap k-label">
                  {pr.sale.linkLabel}
                  <input className="k-input" style={{ height: 52, border: "1px solid #a89e8f", fontSize: 16 }} type="url" inputMode="url" name="saleUrl" placeholder="https://www.tiktok.com/@you/video/…" autoCapitalize="none" autoCorrect="off" />
                </label>
                <label className="k-cap k-label">
                  {pr.sale.fileLabel}
                  <span className="f-file">
                    <input type="file" name="saleShot" accept="image/*" />
                  </span>
                </label>
              </div>
              <label className="f-skip-row">
                <input className="f-skip" type="checkbox" name="skipSale" value="1" />
                {pr.skip}
              </label>
            </fieldset>
            <fieldset className="f-proof">
              <legend>
                <span className="f-proof-h">
                  <span className="f-proof-n">2</span>
                  {pr.lastSale.title}
                </span>
              </legend>
              <div className="f-fields">
                <label className="k-sr" htmlFor="lastSale">
                  {pr.lastSale.title}
                </label>
                <textarea id="lastSale" className="k-input" style={{ border: "1px solid #a89e8f", fontSize: 16, minHeight: 84 }} name="lastSale" rows={3} maxLength={pr.lastSale.maxChars} placeholder={pr.lastSale.placeholder} />
              </div>
              <label className="f-skip-row">
                <input className="f-skip" type="checkbox" name="skipLastSale" value="1" />
                {pr.skip}
              </label>
            </fieldset>
            <fieldset className="f-proof">
              <legend>
                <span className="f-proof-h">
                  <span className="f-proof-n">3</span>
                  {pr.stats.title}
                </span>
              </legend>
              <span className="f-proof-sub">{pr.stats.sub}</span>
              <div className="f-fields">
                <label className="k-cap k-label">
                  {pr.stats.fileLabel}
                  <span className="f-file">
                    <input type="file" name="statsShot" accept="image/*" />
                  </span>
                </label>
              </div>
              <label className="f-skip-row">
                <input className="f-skip" type="checkbox" name="skipStats" value="1" />
                {pr.skip}
              </label>
            </fieldset>
            <label className="f-agree">
              <input type="checkbox" name="grow" value="on" required />
              {KEY_CONFIG.apply.longTerm.checkbox}
            </label>
            <div className="flex flex-col" style={{ marginTop: "auto", gap: 8 }}>
              <ApplySubmit approve={pr.submit} trial={KEY_CONFIG.trial.autoStart ? pr.submitTrial : pr.submit} sending={pr.sending} />
              {waiting > 0 && (
                <span className="k-cap text-center f-in-line" style={{ color: "#4f4840", letterSpacing: ".12em" }}>
                  You&apos;ll be No. {inLine.toLocaleString("en-US")} in line
                </span>
              )}
              <Link href="/key/sign-in" className="k-plain k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 500, color: "#1a1714" }}>
                Already a member? Sign in
              </Link>
            </div>
          </form>
          </div>
        )}
      </main>
    </KeyShell>
  );
}

/** The ad's own tags, carried through the form so the Back Room can show which applications an ad brought in. */
function AdSourceFields({ sp }: { sp: { utm_source?: string; utm_medium?: string; utm_content?: string } }) {
  return (
    <>
      {(["utm_source", "utm_medium", "utm_content"] as const).map((k) => (typeof sp[k] === "string" && sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null))}
    </>
  );
}

/**
 * The bot checks' fields (spam.ts): a honeypot people never see (off screen, hidden from screen readers,
 * skipped by Tab, no autofill), the signed "page made at" stamp, and Cloudflare Turnstile only when both
 * of its keys are set (its widget adds its own hidden field; "interaction-only" = shown only if it needs a tap).
 */
function BotChecks() {
  const ts = turnstileKeys();
  return (
    <>
      <div aria-hidden="true" style={{ position: "absolute", left: -10_000, top: "auto", width: 1, height: 1, overflow: "hidden" }}>
        <label>
          Leave blank
          <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" data-1p-ignore data-lpignore="true" defaultValue="" />
        </label>
      </div>
      <input type="hidden" name={STAMP_FIELD} value={signFormStamp(Date.now(), formSecret())} />
      {ts && (
        <>
          <Script src={TURNSTILE_SCRIPT} strategy="afterInteractive" />
          <div className="cf-turnstile" data-sitekey={ts.siteKey} data-appearance="interaction-only" data-size="flexible" data-theme="light" />
        </>
      )}
    </>
  );
}

/**
 * C · All three proofs skipped: "You're in the trial!" Step 1 is a scent
 * dropdown with the price crossed out and "Buy now" straight to checkout
 * (one-time code already applied; TrialBuy), then the link to set up their
 * account, then what every member gets (The Big Win stamped).
 */
/** A trial step's number and title: a gold serif numeral, then the step in plain words. */
function TrialStepHead({ n, title, dark = false }: { n: number; title: string; dark?: boolean }) {
  return (
    <span className="t-step-h" style={{ color: dark ? "#f2e8d5" : "#1a1714" }}>
      <span className="t-step-n" aria-hidden="true">
        {n}
      </span>
      <span>
        <span className="k-sr">Step {n}: </span>
        {title}
      </span>
    </span>
  );
}

function TrialScreen({ code, token }: { code: string | null; token: string }) {
  const t = KEY_CONFIG.apply.trial;
  return (
    <KeyShell nav={false} background={heroGradient(130, [190, 230, 262, 290, 320])}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 16, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>The trial</Cap>
        </div>
        <h1 className="k-ser text-center" style={{ fontSize: 46, lineHeight: "46px" }}>
          You&apos;re in <span className="k-it">the trial!</span>
        </h1>
        <p className="text-center" style={{ fontSize: 15, lineHeight: "20px", color: "#cfc5b4", marginTop: -6 }}>
          {t.stepsIntro}
        </p>
        <ol className="t-steps" aria-label={t.stepsIntro}>
          <li className="t-step t-step-dark">
            <TrialStepHead n={1} title={t.step1} dark />
            {code ? (
              <>
                <TrialBuy options={trialBuyOptions(code)} token={token} save={dollars(KEY_CONFIG.trial.amountOffCents)} pickLabel={t.pickLabel} buyLabel={t.buyButton} saveLabel={t.saveBadge} />
                <span className="t-code-line">{t.codeLine}</span>
                <a className="t-browse k-u" href={trialShopUrl(code)}>
                  {t.browseLink}
                </a>
              </>
            ) : (
              <>
                <span style={{ fontSize: 17, lineHeight: "22px", fontWeight: 600 }}>{t.codeTitle}</span>
                <span style={{ fontSize: 14, color: "#cfc5b4" }}>{trialCodeMissingLine("screen")}</span>
                <span style={{ fontSize: 13, lineHeight: "18px", color: "#b3a998" }}>{t.step1Why}</span>
              </>
            )}
          </li>
          <li className="t-step">
            <TrialStepHead n={2} title={t.step2} />
            <Link href={`/key/i/${token}`} className="k-pill t-pill-wrap">
              {/* "Get your commission link and code: earn 15%" breaks after the colon on a phone. */}
              {withRate(t.accountButton).split(/(?<=:) /).map((part, i) => (
                <span key={i} className="block">
                  {part}
                </span>
              ))}
            </Link>
            <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>{t.accountLine}</span>
          </li>
          <li className="t-step">
            <TrialStepHead n={3} title={t.step3} />
            <span style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{t.step3Line}</span>
            <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>{t.note}</span>
          </li>
        </ol>
        <div style={{ color: "#1a1714" }}>
          <MemberBenefits />
        </div>
      </main>
    </KeyShell>
  );
}
