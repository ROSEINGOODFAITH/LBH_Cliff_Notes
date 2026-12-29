import { BackLink, Cap, Chk, KeyShell, LinkText } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { keyDay } from "@/lib/key/time";
import { requireKeyMember } from "@/lib/key/session";
import { currentPost, getDrop, getOrCreateDraftPost, getPostLink, postStats } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { memberPostByNumber } from "@/lib/key/posts-service";
import type { AdCheck } from "@/lib/key/adapters";
import { displayLink, fullLink, receiptLink, wordOfSlug } from "@/lib/key/vanity";
import { newPostLinkAction } from "../actions";
import { PostField } from "./post-field";
import { GuideIcon, IconDisc } from "@/components/key/guide-icons";
import { inStoreBonusLabel, inStoreOffer, inStoreUsedLine } from "@/lib/key/instore";
import { memberInStore } from "@/lib/key/instore-service";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyIconDefs } from "@/components/key/key-icons";
import { memberRates } from "@/lib/key/rates";
import { PostTracker } from "./tracker";

export const dynamic = "force-dynamic";

/** The step number, in the same round badge as Home's Start here (1 Copy your link · 2 Post it · 3 Add your post). */
function StepNo({ n, dark }: { n: number; dark?: boolean }) {
  return (
    <span aria-hidden="true" className="flex items-center justify-center" style={{ flexShrink: 0, width: 24, height: 24, borderRadius: 9999, fontSize: 12, fontWeight: 600, ...(dark ? { border: "1px solid #c39a4c", color: "#e6c780" } : { background: "#1a1714", color: "#e6c780" }) }}>
      {n}
    </span>
  );
}

/** Submit ("Add your post"): the same three steps as Home's Start here — copy this post's link, post it, paste the post link — then what the post earns. */
export default async function SubmitPage({ searchParams }: { searchParams: Promise<{ post?: string; store?: string; instore?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  // Old links into the in-store step (the finder's "Film here", "Pick any Ulta") now open the endcap page, same store picked.
  if (typeof sp.store === "string" && sp.store.trim()) redirect(`/key/endcaps?store=${encodeURIComponent(sp.store.trim().slice(0, 10))}`);
  if (sp.instore === "1") redirect("/key/endcaps?any=1");
  const post = (await memberPostByNumber(member.id, sp.post)) ?? (await currentPost(member.id)) ?? (await getOrCreateDraftPost(member));
  const [link, stats, drop, lounge, inStore] = await Promise.all([getPostLink(post), postStats(post.id), post.dropId ? getDrop(post.dropId) : Promise.resolve(null), loungeUnread(member), memberInStore(member.id)]);
  const declineReason = inStore.lastDeclined?.declineReason ?? null;
  const inStoreView = { status: inStore.live ? (inStore.live.status === "approved" ? "approved" : "requested") : inStore.lastDeclined ? "declined" : "none", used: inStore.used, max: inStore.max } as const;
  const word = wordOfSlug(link?.slug, member.vanity ?? ""); // the post's own link keeps the word it was made with
  const offer = inStoreOffer(new Date());
  const checks = (post.adCheck ?? {}) as Record<string, AdCheck>;
  const fetched = [checks.tiktok, checks.instagram].find((c) => c && c.caption) ?? null;
  const anyLocked = post.tiktokLocked || post.igLocked;
  const submittedOn = post.submittedAt ? keyDay(post.submittedAt) : null;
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
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <Cap className="k-mute">Submit{drop ? ` · ${drop.name}` : ` · Post ${post.postNumber}`}</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Add <span className="k-it">your post.</span>
        </h1>

        <div className="flex flex-col" style={{ gap: 8, background: "#0b0a09", color: "#f2e8d5", borderRadius: 18, padding: "14px 16px" }}>
          <div className="flex items-center" style={{ gap: 10 }}>
            <StepNo n={1} dark />
            <b style={{ fontSize: 15 }}>Copy your link</b>
          </div>
          <div className="flex items-center justify-between" style={{ gap: 10 }}>
            <span className="k-mono" style={{ fontSize: 13, letterSpacing: ".02em", overflowWrap: "anywhere" }}>
              <LinkText link={displayLink(word, post.postNumber)} />
            </span>
            <CopyButton text={fullLink(word, post.postNumber)} label="Copy" className="k-gold" style={{ height: 36, padding: "0 14px", border: 0, borderRadius: 9999, fontSize: 13, fontWeight: 600, cursor: "pointer", flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: 12, lineHeight: "17px", color: "#b3a998" }}>
            Put it in your bio or caption. This post&apos;s own link{link ? ` and code ${link.code}` : ""}.
            {link?.expiresAt && codeLive ? ` Code works until ${keyDay(link.expiresAt)}.` : ""}
            {link && !codeLive ? " This code has stopped working. Your link still counts." : ""}
          </div>
        </div>

        {/* Step 2: post it. The guide sits here, where the post is made. */}
        <Link href="/key/guide?from=submit" className="k-plain flex items-center" style={{ gap: 10, minHeight: 52, padding: "6px 14px 6px 16px", borderRadius: 18, background: "#ece6dc", color: "#1a1714" }}>
          <StepNo n={2} />
          <b className="flex-1" style={{ fontSize: 15 }}>
            Post it
          </b>
          <span className="flex items-center" style={{ gap: 6, fontSize: 13, fontWeight: 600, color: "#8a6420" }}>
            <GuideIcon name="book" size={18} plain />
            What not to do
          </span>
          <GuideIcon name="chevron" size={14} plain />
        </Link>

        <div className="flex flex-col" style={{ gap: 10 }}>
          <div className="flex items-center" style={{ gap: 10 }}>
            <StepNo n={3} />
            <b style={{ fontSize: 15 }}>Paste your post link</b>
          </div>
          <PostField key={`tt-${post.id}`} postId={post.id} platform="tiktok" label="TikTok" initialUrl={post.tiktokUrl} initialLocked={post.tiktokLocked} submittedOn={submittedOn} />
          <PostField key={`ig-${post.id}`} postId={post.id} platform="instagram" label="Instagram / Meta" initialUrl={post.igUrl} initialLocked={post.igLocked} submittedOn={submittedOn} />
        </div>

        {/* In-store video: one row. The whole path (store, video, send) is the endcap page. */}
        <Link id="instore" href="/key/endcaps" className="k-plain k-tap flex items-center" style={{ gap: 12, minHeight: 72, padding: "12px 14px", borderRadius: 20, background: "#ece6dc", color: "#1a1714" }}>
          <IconDisc name="camera" />
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{inStoreView.used >= inStoreView.max ? "Your in-store videos" : inStoreView.used > 0 ? "Send another in-store video" : "Filmed inside Ulta?"}</span>
            <span style={{ fontSize: 13, lineHeight: "18px", color: "#3a342d" }}>
              {inStoreView.used > 0 ? `${inStoreView.status === "approved" ? "Approved" : "Sent for approval"} · ${inStoreUsedLine(inStore.used)}` : `${inStoreBonusLabel(offer.bonusCents)} per approved video`}
            </span>
            {declineReason && <span style={{ fontSize: 13, lineHeight: "18px", color: "#9a3412" }}>Last one wasn&apos;t approved. You can send another.</span>}
          </span>
          <GuideIcon name="chevron" size={16} plain strokeWidth={2} style={{ color: "#8a6420" }} />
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

        {anyLocked && (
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
        )}

        <PostTracker draft={!anyLocked && post.status === "draft"} stats={stats} receiptUrl={receiptLink(word, post.postNumber)} inStore={{ bonus: inStoreBonusLabel(inStore.live?.bonusCents ?? offer.bonusCents), status: inStoreView.status, store: KEY_CONFIG.inStoreVideo.selectStores }} rates={memberRates(member)} />
        <div style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>Payouts go out after sign-off.</div>
        {!(post.status === "draft" && !anyLocked) && (
          <form action={newPostLinkAction} style={{ marginTop: "auto" }}>
            <button type="submit" className="k-pill">
              Submit another post
            </button>
          </form>
        )}
        <Link href="/key/posts" id="s-posts" className="k-link" style={{ alignSelf: "center" }}>My posts</Link>
      </main>
    </KeyShell>
  );
}
