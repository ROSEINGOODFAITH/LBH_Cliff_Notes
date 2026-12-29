import { CopyButton } from "@/components/key/key-client";
import { IconCamera, IconChevron, IconLink, IconReceipt } from "@/components/key/key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { rateLabel } from "@/lib/key/rates";
import { formatMoney } from "@/lib/key/money";

const tag = { display: "inline-flex", alignItems: "center", height: 22, padding: "0 8px", borderRadius: 9999, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" } as const;
const count = { fontSize: 30, lineHeight: "30px" } as const;

/**
 * Submit → the live tracker for one post. By David's request this screen
 * shows "You earn 15%" on orders through the link or code. The Ulta receipts
 * row is the highlighted one ("Ulta bonus"); its own rate is no longer printed
 * here (David, Dec 28 2026: one number on this screen, the link rate), with
 * how fans send a receipt (a button that copies the full public receipt link
 * for this post) and the in-store video bonus right beside it, so both Ulta
 * rewards sit together. Each row shows what it earned once there is something
 * to show.
 */
export function PostTracker({
  draft,
  stats,
  receiptUrl,
  inStore,
  rates,
}: {
  /** Nothing submitted for this post yet: no LIVE header and no per-post counts, just what the post earns. */
  draft?: boolean;
  stats: { bottles: number; cashCents: number; ordered: number; receipts: number; orderedCents: number; receiptCents: number };
  /** Full public URL of the shopper Receipt Drop for this post. */
  receiptUrl: string;
  /** The in-store video bonus: its amount, and where this creator's own request stands. */
  inStore: { bonus: string; status: "none" | "requested" | "approved" | "declined"; store: string };
  /** This creator's rates (their own when the team set one). Defaults to the standard rates. */
  rates?: { link: number; ulta: number };
}) {
  const c = KEY_CONFIG;
  const earn = { link: rateLabel(rates?.link ?? c.commissionRate) };
  return (
    <section aria-label={draft ? "What this post earns" : "Live tracker"} className="flex flex-col" style={{ background: "#0b0a09", color: "#f2e8d5", borderRadius: 22, padding: "20px 16px 16px", gap: 14 }}>
      {draft ? (
        <span className="k-cap k-cap-b k-goldt" style={{ padding: "0 4px" }}>
          What you earn
        </span>
      ) : (
        <>
          <div className="flex items-center justify-between" style={{ padding: "0 4px" }}>
            <span className="flex items-center" style={{ gap: 8, fontSize: 12, fontWeight: 600, letterSpacing: ".08em", color: "#f3dc9c" }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 9999, background: "#4ade80", boxShadow: "0 0 0 4px rgba(74,222,128,.2)" }} />
              LIVE
            </span>
            <span style={{ fontSize: 12, color: "#8f8576" }}>Updated just now</span>
          </div>
          <div className="flex items-end justify-between" style={{ padding: "0 4px" }}>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <span style={{ fontSize: 13, color: "#b3a998" }}>{c.terms.metric} · this post</span>
              <span className="k-ser" style={{ fontSize: 54, lineHeight: "52px" }}>
                {stats.bottles.toLocaleString("en-US")}
              </span>
            </div>
            <span className="flex flex-col items-end" style={{ gap: 2 }}>
              <span style={{ fontSize: 13, color: "#b3a998" }}>Earned</span>
              <span className="k-goldt" style={{ fontSize: 26, fontWeight: 600 }}>
                {formatMoney(stats.cashCents)}
              </span>
            </span>
          </div>
        </>
      )}

      {/* Ordered: through the link or code */}
      <div id="t-ordered" className="flex items-center" style={{ gap: 12, minHeight: 56, padding: draft ? "0 4px" : "10px 4px 0", borderTop: draft ? undefined : "1px solid #2e2924" }}>
        <IconLink label="Your link" quiet size={22} />
        <span className="flex flex-1 flex-col" style={{ gap: 4, minWidth: 0 }}>
          <span className="flex flex-wrap items-center" style={{ gap: "4px 8px" }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>Ordered</span>
            <span style={{ ...tag, border: "1px solid #6b5526", color: "#e6c780" }}>You earn {earn.link}</span>
          </span>
          <span style={{ fontSize: 12, color: "#8f8576" }}>Through your link or code</span>
        </span>
        <span className="flex flex-col items-end" style={{ gap: 2, flexShrink: 0 }}>
          {!draft && (
            <span className="k-ser" style={count}>
              {stats.ordered}
            </span>
          )}
          {stats.orderedCents > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: "#e6c780" }}>{formatMoney(stats.orderedCents)}</span>}
        </span>
      </div>

      {/* Ulta: the highlighted group. Receipts pay more, and the in-store video bonus sits with them. */}
      <div id="t-ulta" className="flex flex-col" style={{ gap: 12, padding: 14, borderRadius: 18, background: "linear-gradient(160deg, rgba(230,199,128,.2), rgba(230,199,128,.07) 60%)", boxShadow: "inset 0 0 0 1.5px #c39a4c, 0 0 20px rgba(255,212,130,.28)" }}>
        <div className="flex items-start" style={{ gap: 12 }}>
          <IconReceipt label="Ulta receipt" quiet size={24} style={{ marginTop: 2 }} />
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span className="flex flex-wrap items-center" style={{ gap: "4px 8px" }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>Ulta receipts</span>
              <span className="k-gold" style={tag}>
                Ulta bonus
              </span>
            </span>
            {/* David (Dec 28 2026): one rate on this screen, the link rate. The receipt rate itself is unchanged; it just isn't printed here. */}
            <span style={{ fontSize: 12, color: "#b3a998" }}>When a fan buys at Ulta</span>
          </span>
          <span className="flex flex-col items-end" style={{ gap: 2, flexShrink: 0 }}>
            {!draft && (
              <span className="k-ser" style={count}>
                {stats.receipts}
              </span>
            )}
            {stats.receiptCents > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: "#e6c780" }}>{formatMoney(stats.receiptCents)}</span>}
          </span>
        </div>
        <div className="flex flex-col" style={{ gap: 8, borderTop: "1px solid rgba(195,154,76,.4)", paddingTop: 12 }}>
          <span style={{ fontSize: 14, lineHeight: "19px" }}>Fans upload their Ulta receipt on your page.</span>
          <CopyButton text={receiptUrl} label="Copy my receipt link" className="k-pill k-gold k-pill-gold" style={{ height: 48, fontSize: 15 }} />
        </div>
        <a href="/key/endcaps" id="t-instore" className="k-plain flex flex-col" style={{ gap: 6, minHeight: 56, padding: "10px 10px 10px 12px", borderRadius: 14, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px rgba(195,154,76,.6)" }}>
          <span className="flex items-center" style={{ gap: 10 }}>
            <IconCamera label="In-store video" quiet size={22} />
            <span className="flex-1" style={{ minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: "18px" }}>
              Film inside {inStore.store.replace(/ store$/, "")}
            </span>
            <IconChevron label="Go to the in-store video page" quiet size={16} tone="current" style={{ transform: "rotate(-90deg)", color: "#e6c780" }} />
          </span>
          <span className="flex items-end justify-between" style={{ gap: 10 }}>
            <span style={{ fontSize: 12, lineHeight: "16px", color: "#b3a998", minWidth: 0 }}>{inStore.status === "approved" ? "Approved." : inStore.status === "requested" ? "Sent for approval. Paid only once approved." : "Only approved videos are paid."}</span>
            <span className="flex flex-col items-end" style={{ flexShrink: 0 }}>
              <span className="k-ser k-goldt" style={{ fontSize: 30, lineHeight: "30px" }}>
                {inStore.bonus}
              </span>
              <span style={{ fontSize: 10, lineHeight: "12px", color: "#b3a998", whiteSpace: "nowrap" }}>per approved video</span>
            </span>
          </span>
        </a>
      </div>
    </section>
  );
}
