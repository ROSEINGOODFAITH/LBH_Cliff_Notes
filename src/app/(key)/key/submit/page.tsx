import { BackLink, Cap, Chk, KeyShell, LinkText } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { shortDate } from "@/lib/key/bonus";
import { formatMoney } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { currentPost, getDrop, getOrCreateDraftPost, getPostLink, postStats } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";
import type { AdCheck } from "@/lib/key/adapters";
import { displayLink, fullLink } from "@/lib/key/vanity";
import { newPostLinkAction } from "../actions";
import { PostField } from "./post-field";
import { InStoreVideo, type InStoreView } from "./instore-video";
import { FindYourStore, InStoreFinePrint } from "@/components/key/gift-key-points";
import { GuideIcon, IconDisc } from "@/components/key/guide-icons";
import { inStoreBonusLabel } from "@/lib/key/instore";
import { memberInStore } from "@/lib/key/instore-service";
import Link from "next/link";

export const dynamic = "force-dynamic";

/** Submit: one link + code per post, paste the post URLs, watch that post's Bottles Sold. */
export default async function SubmitPage() {
  const { member } = await requireKeyMember();
  const post = (await currentPost(member.id)) ?? (await getOrCreateDraftPost(member));
  const [link, stats, drop, lounge, inStore] = await Promise.all([getPostLink(post), postStats(post.id), post.dropId ? getDrop(post.dropId) : Promise.resolve(null), loungeUnread(member), memberInStore(member.id)]);
  const inStoreView: InStoreView = inStore.live
    ? { status: inStore.live.status === "approved" ? "approved" : "requested", store: inStore.live.store, postNumber: inStore.postNumber, declineReason: null, money: inStore.money }
    : { status: inStore.lastDeclined ? "declined" : "none", store: null, postNumber: null, declineReason: inStore.lastDeclined?.declineReason ?? null, money: null };
  const word = member.vanity ?? "";
  const checks = (post.adCheck ?? {}) as Record<string, AdCheck>;
  const fetched = [checks.tiktok, checks.instagram].find((c) => c && c.caption) ?? null;
  const anyLocked = post.tiktokLocked || post.igLocked;
  const submittedOn = post.submittedAt ? shortDate(post.submittedAt) : null;
  const stage = stats.anyPaid ? 4 : stats.bottles > 0 ? 3 : post.status === "approved" || post.adFlag !== null ? 2 : anyLocked ? 1 : 0;
  const steps: Array<[string, number]> = [
    ["Received", 1],
    ["Checked", 2],
    ["Earning", 3],
    ["Paid", 4],
  ];
  const codeLive = link && !link.disabledAt && (!link.expiresAt || link.expiresAt.getTime() > Date.now());

  return (
    <KeyShell active="/key/submit" loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <Cap className="k-mute">Submit{drop ? ` · ${drop.name}` : ` · Post ${post.postNumber}`}</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Submit <span className="k-it">your link.</span>
        </h1>

        <div className="flex flex-col" style={{ gap: 8, background: "#0b0a09", color: "#f2e8d5", borderRadius: 18, padding: "14px 16px" }}>
          <div className="flex items-center justify-between">
            <Cap gold className="k-cap-b">
              Step 1 · Your link for this post
            </Cap>
            <span style={{ fontSize: 11, color: "#b3a998" }}>Made in 1 tap</span>
          </div>
          <div className="flex items-center justify-between" style={{ gap: 10 }}>
            <span className="k-mono" style={{ fontSize: 13, letterSpacing: ".02em", overflowWrap: "anywhere" }}>
              <LinkText link={displayLink(word, post.postNumber)} />
            </span>
            <CopyButton text={fullLink(word, post.postNumber)} label="Copy" className="k-gold" style={{ height: 36, padding: "0 14px", border: 0, borderRadius: 9999, fontSize: 13, fontWeight: 600, cursor: "pointer", flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 12, lineHeight: "17px", color: "#b3a998" }}>
            Put it in your bio or caption. Each post gets its own link{link ? ` + code ${link.code}` : ""}, so every sale counts to the right post.
            {link?.expiresAt && codeLive ? ` The code works until ${shortDate(link.expiresAt)}.` : ""}
            {link && !codeLive ? " This code has stopped working. Your link still counts." : ""}
          </div>
        </div>

        <div className="flex flex-col" style={{ gap: 10 }}>
          <Cap className="k-mute">Step 2 · Paste your post links</Cap>
          <PostField key={`tt-${post.id}`} postId={post.id} platform="tiktok" label="TikTok" initialUrl={post.tiktokUrl} initialLocked={post.tiktokLocked} submittedOn={submittedOn} />
          <PostField key={`ig-${post.id}`} postId={post.id} platform="instagram" label="Instagram / Meta" initialUrl={post.igUrl} initialLocked={post.igLocked} submittedOn={submittedOn} />
        </div>

        <InStoreVideo
          key={`instore-${post.id}-${inStoreView.status}`}
          postId={post.id}
          postNumber={post.postNumber}
          postHasLink={anyLocked}
          view={inStoreView}
          bonus={inStoreBonusLabel(inStore.live?.bonusCents)}
          approveDays={KEY_CONFIG.inStoreVideo.approveWithinDays}
          icon={<IconDisc name="camera" />}
          findStore={<FindYourStore />}
          finePrint={<InStoreFinePrint label="The rules" />}
        />

        <Link href="/key/guide?from=submit" className="k-plain flex items-center" style={{ gap: 10, minHeight: 48, padding: "6px 14px", borderRadius: 14, border: "1px solid #b9ae9e", color: "#1a1714", fontSize: 14, fontWeight: 600 }}>
          <GuideIcon name="book" size={20} plain />
          <span className="flex-1">What not to do</span>
          <span style={{ fontSize: 12, fontWeight: 400, color: "#4f4840" }}>Hooks and angles</span>
          <GuideIcon name="chevron" size={14} plain />
        </Link>

        {anyLocked && (
          <div className="flex" style={{ gap: 14, background: "#ece6dc", borderRadius: 20, padding: 12 }}>
            <div aria-hidden="true" style={{ position: "relative", width: 80, height: 124, borderRadius: 12, background: "linear-gradient(180deg,#000,#2e200c 60%,#a77d3a)", flexShrink: 0, overflow: "hidden" }}>
              <div style={{ position: "absolute", left: 32, top: 50, width: 0, height: 0, borderLeft: "16px solid #f2e8d5", borderTop: "10px solid transparent", borderBottom: "10px solid transparent" }} />
            </div>
            <div className="flex flex-col" style={{ gap: 6, minWidth: 0 }}>
              <div style={{ fontSize: 12, color: "#4f4840" }}>
                {fetched ? `Fetched · ${fetched.source === "tiktok_oembed" ? "TikTok" : "Instagram"}` : "Received"}
                {submittedOn ? ` · ${submittedOn}` : ""}
              </div>
              <div style={{ fontSize: 14, lineHeight: "20px", overflowWrap: "anywhere" }}>{fetched?.caption ? `"${fetched.caption.slice(0, 140)}${fetched.caption.length > 140 ? "…" : ""}"` : "We have your link. We'll check the post for you."}</div>
              <div className="flex items-center" style={{ gap: 6, fontSize: 12 }}>
                {post.adFlag === true ? (
                  <>
                    <Chk label="Verified" /> #ad found
                  </>
                ) : post.adFlag === false ? (
                  <span className="k-fix">Add #ad to your caption</span>
                ) : (
                  <span style={{ color: "#4f4840" }}>#ad check: we&apos;ll look by hand. Tag it {KEY_CONFIG.disclosureTags[0]}.</span>
                )}
              </div>
            </div>
          </div>
        )}

        <ol aria-label="Status" className="grid grid-cols-4" style={{ margin: 0, padding: 0, listStyle: "none", gap: 6 }}>
          {steps.map(([name, n]) => {
            const now = n === 3 && stage === 3;
            const done = n < stage || (n === stage && !now);
            return (
              <li key={name} className="flex flex-col" style={{ gap: 6 }}>
                <div className={now ? "k-gold" : ""} style={{ height: 3, borderRadius: 3, background: now ? undefined : done ? "#1a1714" : "#b9ae9e" }} />
                <span style={{ fontSize: 13, fontWeight: 600, color: now ? "#8a6420" : done ? "#1a1714" : "#4f4840" }}>{name}</span>
                <span style={{ fontSize: 11, color: "#4f4840" }}>{now ? "Now" : done ? "Done" : stage + 1 === n ? "Next" : "—"}</span>
              </li>
            );
          })}
        </ol>

        <section className="flex flex-col" style={{ background: "#0b0a09", color: "#f2e8d5", borderRadius: 22, padding: 20, gap: 14 }}>
          <div className="flex items-center justify-between">
            <span className="flex items-center" style={{ gap: 8, fontSize: 12, fontWeight: 600, letterSpacing: ".08em", color: "#f3dc9c" }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 9999, background: "#4ade80", boxShadow: "0 0 0 4px rgba(74,222,128,.2)" }} />
              LIVE
            </span>
            <span style={{ fontSize: 12, color: "#8f8576" }}>Updated just now</span>
          </div>
          <div className="flex items-end justify-between">
            <div className="flex flex-col" style={{ gap: 2 }}>
              <span style={{ fontSize: 13, color: "#b3a998" }}>{KEY_CONFIG.terms.metric} · this post</span>
              <span className="k-ser" style={{ fontSize: 54, lineHeight: "52px" }}>
                {stats.bottles.toLocaleString("en-US")}
              </span>
            </div>
            <span className="flex flex-col items-end" style={{ gap: 2 }}>
              <span style={{ fontSize: 13, color: "#b3a998" }}>Earned</span>
              <span className="k-goldt" style={{ fontSize: 26, fontWeight: 600 }}>
                {formatMoney(stats.cashCents, { whole: true })}
              </span>
            </span>
          </div>
          <div className="flex flex-col" style={{ borderTop: "1px solid #2e2924", paddingTop: 4 }}>
            {[
              ["Ordered", "Through your link or code", stats.ordered],
              ["Ulta receipts", "Fans uploaded their receipt", stats.receipts],
            ].map(([t, sub, v], i) => (
              <div key={String(t)} className="flex items-center justify-between" style={{ minHeight: 48, borderTop: i ? "1px solid #2e2924" : undefined }}>
                <span className="flex flex-col" style={{ gap: 2 }}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{t}</span>
                  <span style={{ fontSize: 12, color: "#8f8576" }}>{sub}</span>
                </span>
                <span className="k-ser" style={{ fontSize: 30, lineHeight: "30px" }}>
                  {v}
                </span>
              </div>
            ))}
          </div>
        </section>
        <div style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>
          Ulta fans send their receipt at <span className="k-mono">/r/{word}?p={post.postNumber}</span> so it counts to this post. Payouts go out after sign-off.
        </div>
        <form action={newPostLinkAction} style={{ marginTop: "auto" }}>
          <button type="submit" className="k-pill" disabled={post.status === "draft" && !anyLocked}>
            Submit another post
          </button>
        </form>
      </main>
    </KeyShell>
  );
}
