import Link from "next/link";
import { movedState, prebuiltTags } from "@/lib/key/prebuilt";

const tag = { display: "inline-flex", alignItems: "center", height: 22, padding: "0 8px", borderRadius: 9999, border: "1px solid #6b5526", color: "#e6c780", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", textDecoration: "none" } as const;

/**
 * The small tags that mark a pre-built person in the Back Room lists:
 * "Added by you", and "Moved from Simple Affiliate" when they came from there.
 * With `href` the tags open what was set up for them.
 */
export function PrebuiltTags({ pre, href }: { pre: { movedFrom?: string | null; movedConfirmedAt?: Date | null } | null | undefined; href?: string }) {
  const tags = prebuiltTags(pre);
  if (!tags.length) return null;
  // Until someone confirms they were switched off in Simple Affiliate, that tag stays in the warning colour.
  const open = movedState(pre) === "open";
  const look = (t: string) => (open && t !== tags[0] ? { ...tag, borderColor: "#6b3a2e", color: "#f0a58f" } : tag);
  return (
    <div className="flex flex-wrap" style={{ gap: 6, paddingTop: 6 }}>
      {tags.map((t) =>
        href ? (
          <Link key={t} href={href} style={look(t)} title="See what was set up for them">
            {t}
          </Link>
        ) : (
          <span key={t} style={look(t)}>
            {t}
          </span>
        ),
      )}
    </div>
  );
}

/** The way into "Add a creator" from the Waitlist and Members & Keys. */
export function AddCreatorLink() {
  return (
    <Link href="/key-admin/add-creator" className="a-btn a-btn-gold a-btn-lg" style={{ alignSelf: "flex-start" }}>
      + Add a creator who is already selling
    </Link>
  );
}
