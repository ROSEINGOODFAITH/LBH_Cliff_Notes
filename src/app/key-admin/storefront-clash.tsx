import { cache } from "react";
import { KEY_CONFIG } from "@/lib/key/config";
import { wordsTakenOnStorefront } from "@/lib/key/storefront-words";

/** Once per page load, however many places ask. */
const takenWords = cache((joined: string) => wordsTakenOnStorefront(joined ? joined.split(",") : []));

/**
 * Admin only: members whose word is taken on the storefront (a real page or a
 * Shopify URL redirect, usually Simple Affiliate). That page or redirect wins,
 * so their link does not credit them. Shows nothing when all words are clear.
 */
export async function StorefrontClashWarning({ members }: { members: Array<{ handle: string; vanity: string | null }> }) {
  const words = members.map((m) => m.vanity).filter((w): w is string => Boolean(w)).sort();
  const taken = new Set(await takenWords(words.join(",")));
  const hits = members.filter((m) => m.vanity && taken.has(m.vanity));
  if (!hits.length) return null;
  return (
    <div role="note" className="a-warn" style={{ fontSize: 13, lineHeight: "19px", maxWidth: 760, padding: "10px 12px", border: "1px solid #6b3a2e", borderRadius: 12 }}>
      These links are taken on {KEY_CONFIG.storefrontHost}, so they don&rsquo;t credit the member. Remove the redirect in Shopify or give them a new word:{" "}
      {hits.map((m, i) => (
        <span key={m.vanity} className="k-mono">
          {i ? ", " : ""}
          {m.handle} /{m.vanity}
        </span>
      ))}
    </div>
  );
}
