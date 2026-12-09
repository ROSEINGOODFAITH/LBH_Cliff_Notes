import "./receipt.css";
import { Cap, KeyShell, Notice } from "@/components/key/key-ui";
import { KEY_CONFIG, scentImage } from "@/lib/key/config";
import { receiptPageOpen, receiptPostNumber } from "@/lib/key/receipts";
import { getMemberByVanity } from "@/lib/key/service";
import { submitReceiptAction } from "./actions";
import { ReceiptDropForm } from "./receipt-form";

export const dynamic = "force-dynamic";

function Shell({ word, name, children, title, sub }: { word: string; name: string | null; children?: React.ReactNode; title: React.ReactNode; sub: string }) {
  return (
    <KeyShell nav={false}>
      <section className="flex flex-col text-center" style={{ background: "linear-gradient(180deg,#000 0%,#0b0a09 60%,#3a2810 85%,#8a6a2e 100%)", color: "#f2e8d5", padding: "18px 24px 24px", gap: 10 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>/{word}</Cap>
        </div>
        {name && (
          <Cap gold style={{ fontSize: 11, marginTop: 8 }}>
            A gift from {name}
          </Cap>
        )}
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          {title}
        </h1>
        <p style={{ fontSize: 16, lineHeight: "22px", color: "#cfc5b4" }}>{sub}</p>
      </section>
      {children && (
        <main className="flex flex-1 flex-col" style={{ padding: "22px 24px 26px", gap: 16 }}>
          {children}
        </main>
      )}
    </KeyShell>
  );
}

/**
 * Public Receipt Drop: "Bought it at Ulta? Have a mini on us." One screen:
 * snap the receipt, an email, tap a mini. Served at /r/[word] and
 * /r/[word]/[n] (one post); the older /r/[word]?p=3 still works.
 * Shoppers reach it through laurelbathhouse.com/r/..., which sends them here.
 */
export default async function ReceiptDropPage({ params, searchParams }: { params: Promise<{ word: string; n?: string }>; searchParams: Promise<{ done?: string; err?: string; p?: string; mini?: string }> }) {
  const { word: raw, n } = await params;
  const sp = await searchParams;
  const word = raw.toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
  const post = receiptPostNumber(n ?? sp.p);
  const member = word.length >= 3 ? await getMemberByVanity(word) : null;
  const name = member ? (member.name?.split(/\s+/)[0] ?? `@${member.tiktokHandle ?? member.igHandle ?? word}`) : null;

  // A paused creator's page still takes the shopper's receipt (it goes to David's review, never auto-approved).
  if (!member || !receiptPageOpen(member.status)) {
    return (
      <Shell word={word || "…"} name={null} title={<>We can&apos;t find <span className="k-it">that page.</span></>} sub="Check the link from the creator who sent you.">
        <Notice>Ask them for their Laurel Bath House link and try again.</Notice>
      </Shell>
    );
  }

  if (sp.done) {
    if (sp.done === "duplicate") return <Shell word={word} name={name} title={<>We&apos;ve seen <span className="k-it">this receipt.</span></>} sub="Each receipt works once." />;
    return (
      <Shell
        word={word}
        name={name}
        title={
          <>
            Got it. <span className="k-it">Thank you.</span>
          </>
        }
        sub={sp.mini === "0" ? "One mini per person, so we'll check this one by hand." : "We'll email you to claim your free mini."}
      />
    );
  }

  const minis = KEY_CONFIG.receipts.minis.map((m) => ({ name: m, image: scentImage(m) }));
  return (
    <Shell word={word} name={name} title={<>Bought it at Ulta?<br /><span className="k-it">Have a mini on us.</span></>} sub="Snap your receipt. Pick a mini. Done.">
      {sp.err === "creator" && <Notice tone="warn">We couldn&apos;t find that creator&apos;s page.</Notice>}
      <ReceiptDropForm action={submitReceiptAction} word={word} post={post} minis={minis} err={sp.err ?? null} />
    </Shell>
  );
}
