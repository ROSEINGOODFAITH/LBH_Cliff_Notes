import { Cap, KeyShell, Notice } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { getOpenDrop, listMemberPosts, postStats } from "@/lib/key/service";
import { codeFor, displayLink, fullLink } from "@/lib/key/vanity";
import { newPostLinkAction } from "../actions";
import { PostField } from "./post-field";

export const dynamic = "force-dynamic";

export default async function SubmitPage() {
  const { member } = await requireKeyMember();
  const [posts, drop] = await Promise.all([listMemberPosts(member.id), getOpenDrop()]);
  const current = posts.find((p) => p.status === "draft") ?? posts[0] ?? null;
  const stats = current ? await postStats(current.id) : null;
  const word = member.vanity!;

  return (
    <KeyShell active="/key/submit">
      <main className="flex flex-col gap-5 px-6 pb-8 pt-6">
        <Cap className="k-mute">Submit{drop ? ` · ${drop.name}` : ""}</Cap>
        <h1 className="k-ser text-[44px] leading-[46px] italic">Submit your link.</h1>
        {drop?.brief && <Notice>{drop.brief}</Notice>}

        <section className="k-card flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Cap className="font-semibold">Step 1 · Your link for this post</Cap>
            <Cap className="text-[#8a6420]">Made in 1 tap</Cap>
          </div>
          {current ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[16px] font-semibold">{displayLink(word, current.postNumber)}</span>
                <CopyButton text={fullLink(word, current.postNumber)} className="k-pill k-pill-sm" />
              </div>
              <p className="text-[13px] k-mute">
                Put it in your bio or caption. Each post gets its own link + code <b>{codeFor(word, current.postNumber)}</b>, so every sale counts to the right post.
              </p>
            </>
          ) : (
            <form action={newPostLinkAction}>
              <button className="k-pill" type="submit">
                Make my post link
              </button>
            </form>
          )}
        </section>

        {current && (
          <section className="flex flex-col gap-4">
            <Cap className="font-semibold">Step 2 · Paste your post links</Cap>
            <PostField key={`${current.id}-tt`} postId={current.id} platform="tiktok" label="TikTok" initialUrl={current.tiktokUrl} initialLocked={current.tiktokLocked} />
            <PostField key={`${current.id}-ig`} postId={current.id} platform="instagram" label="Instagram / Meta" initialUrl={current.igUrl} initialLocked={current.igLocked} />
            <div className="flex flex-wrap gap-2">
              <span className={current.adFlag ? "k-chip" : "k-chip k-chip-off"}>{current.adFlag === null ? "#ad · checking" : current.adFlag ? "#ad found" : "#ad missing — add it"}</span>
              <span className={current.status === "approved" ? "k-chip" : "k-chip k-chip-off"}>Status · {current.status}</span>
            </div>
          </section>
        )}

        {current && stats && (
          <section className="k-dark flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="k-live">
                <span className="k-dot" aria-hidden="true" />
                Live
              </span>
              <Cap className="text-[#b3a998]">Post {current.postNumber}</Cap>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-[14px]" style={{ color: "#cfc5b4" }}>
                This post so far · {stats.bottles} {KEY_CONFIG.terms.metric}
              </span>
              <span className="k-ser k-goldt text-[44px] leading-[44px]">{formatMoney(stats.cashCents, { whole: true })}</span>
            </div>
            <div className="flex justify-between border-t pt-2 text-[14px]" style={{ borderColor: "#2a2622" }}>
              <span>Ordered · through your link or code</span>
              <b>{stats.ordered}</b>
            </div>
            <div className="flex justify-between text-[14px]">
              <span>
                Ulta receipts <span className="k-cap text-[#e6c780]">2× bottles</span>
              </span>
              <b>{stats.receipts}</b>
            </div>
            <div className="flex justify-between border-t pt-2 text-[14px] font-semibold" style={{ borderColor: "#2a2622" }}>
              <span>Cash</span>
              <span>{formatMoney(stats.cashCents)}</span>
            </div>
            <p className="text-[12px]" style={{ color: "#8f8576" }}>
              {Math.round(KEY_CONFIG.commissionRate * 100)}% of every sale · Ulta receipts count 2× on the leaderboard and pools, paid 1× · payouts wait for sign-off.
            </p>
          </section>
        )}

        {current && current.status !== "draft" && (
          <form action={newPostLinkAction}>
            <button className="k-pill" type="submit">
              Submit another post
            </button>
          </form>
        )}
      </main>
    </KeyShell>
  );
}
