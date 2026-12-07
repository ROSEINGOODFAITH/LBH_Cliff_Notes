import { Cap, Chk, InfoDot, KeyShell, Notice } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { getMemberByVanity } from "@/lib/key/service";
import { submitReceiptAction } from "./actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  creator: "We couldn't find that creator's page.",
  photo: "Add a clear photo of your receipt (under 8 MB).",
  email: "Add an email so we can send tracking.",
  mini: "Pick your mini.",
  address: "We need a street, city and ZIP to ship your mini.",
};

function Shell({ word, name, children, title, sub }: { word: string; name: string | null; children: React.ReactNode; title: React.ReactNode; sub: string }) {
  return (
    <KeyShell nav={false}>
      <section className="flex flex-col text-center" style={{ background: "linear-gradient(180deg,#000 0%,#0b0a09 60%,#3a2810 85%,#8a6a2e 100%)", color: "#f2e8d5", padding: "18px 24px 26px", gap: 10 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap style={{ color: "#b3a998" }}>/{word}</Cap>
        </div>
        {name && (
          <Cap gold style={{ fontSize: 11, marginTop: 10 }}>
            A gift from {name}
          </Cap>
        )}
        <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "44px" }}>
          {title}
        </h1>
        <p style={{ fontSize: 15, lineHeight: "22px", color: "#cfc5b4" }}>{sub}</p>
      </section>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 16 }}>
        {children}
      </main>
    </KeyShell>
  );
}

function StepStrip({ at }: { at: 2 | 3 }) {
  const steps = ["1 · Scanned", "2 · Receipt", "3 · Mini ships"];
  return (
    <ol className="grid grid-cols-3" style={{ margin: 0, padding: 0, listStyle: "none", gap: 6 }}>
      {steps.map((t, i) => {
        const n = i + 1;
        const cur = n === at;
        return (
          <li key={t} className="flex flex-col" style={{ gap: 6 }}>
            <div className={cur ? "k-gold" : ""} style={{ height: 3, borderRadius: 3, background: cur ? undefined : n < at ? "#1a1714" : "#b9ae9e" }} />
            <span style={{ fontSize: 12, ...(cur ? { fontWeight: 600, color: "#8a6420" } : n > at ? { color: "#4f4840" } : {}) }}>{t}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Public Receipt Drop: "Bought it at Ulta? Have a mini on us." */
export default async function ReceiptDropPage({ params, searchParams }: { params: Promise<{ word: string }>; searchParams: Promise<{ done?: string; err?: string; p?: string; mini?: string }> }) {
  const { word: raw } = await params;
  const sp = await searchParams;
  const word = raw.toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
  const member = word.length >= 3 ? await getMemberByVanity(word) : null;
  const name = member ? (member.name?.split(/\s+/)[0] ?? `@${member.tiktokHandle ?? member.igHandle ?? word}`) : null;

  if (!member || member.status !== "active") {
    return (
      <Shell word={word || "…"} name={null} title={<>We can&apos;t find <span className="k-it">that page.</span></>} sub="Check the link from the creator who sent you.">
        <Notice>Ask them for their Laurel Bath House link and try again.</Notice>
      </Shell>
    );
  }

  if (sp.done) {
    const duplicate = sp.done === "duplicate";
    const noMini = sp.mini === "0";
    return (
      <Shell
        word={word}
        name={name}
        title={
          duplicate ? (
            <>
              We&apos;ve seen <span className="k-it">this receipt.</span>
            </>
          ) : (
            <>
              Got it. <span className="k-it">Thank you.</span>
            </>
          )
        }
        sub={duplicate ? "Each receipt works once." : noMini ? "Your receipt is in. One mini per person, so we'll check this one by hand." : sp.done === "approved" ? "Your mini is on the list. Tracking lands in your inbox." : "We're checking your receipt. If it clears, your mini ships and tracking lands in your inbox."}
      >
        {!duplicate && <StepStrip at={3} />}
        <div className="flex items-center justify-center" style={{ gap: 6, fontSize: 12, color: "#4f4840", textAlign: "center", marginTop: "auto" }}>
          <InfoDot /> One per receipt, one per person. Terms apply.
        </div>
      </Shell>
    );
  }

  const field = { height: 52, fontSize: 15 } as const;
  return (
    <Shell word={word} name={name} title={<>Bought it at Ulta? <span className="k-it">Have a mini on us.</span></>} sub="Snap your receipt. We ship a free mini of another scent.">
      <StepStrip at={2} />
      {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}
      <form action={submitReceiptAction} className="flex flex-1 flex-col" style={{ gap: 16 }}>
        <input type="hidden" name="word" value={word} />
        {sp.p && /^\d{1,4}$/.test(sp.p) && <input type="hidden" name="post" value={sp.p} />}
        <div className="flex items-start" style={{ gap: 16 }}>
          <div aria-hidden="true" className="k-mono" style={{ width: 130, flexShrink: 0, background: "#fbf8f2", padding: "12px 10px 18px", boxShadow: "0 10px 20px rgba(0,0,0,.15)", clipPath: "polygon(0 0, 100% 0, 100% 94%, 92% 100%, 84% 94%, 76% 100%, 68% 94%, 60% 100%, 52% 94%, 44% 100%, 36% 94%, 28% 100%, 20% 94%, 12% 100%, 4% 94%, 0 100%)", fontSize: 9, lineHeight: "14px", color: "#1a1714", transform: "rotate(-3deg)" }}>
            <div style={{ textAlign: "center", fontWeight: 500 }}>ULTA BEAUTY</div>
            <div style={{ textAlign: "center" }}>STORE # · DATE</div>
            <div style={{ borderTop: "1px dashed #b9ae9e", margin: "6px 0" }} />
            <div>LIP GLOSS ........</div>
            <div style={{ background: "#f1dc9e", margin: "0 -4px", padding: "0 4px" }}>LBH ..............</div>
            <div>COTTON PADS ......</div>
            <div style={{ borderTop: "1px dashed #b9ae9e", margin: "6px 0" }} />
            <div>RCPT ....-....-....</div>
          </div>
          <div className="flex flex-col" style={{ gap: 10, paddingTop: 6, minWidth: 0 }}>
            {["The LBH item shows", "Ulta store + date show", "Receipt number shows"].map((t) => (
              <div key={t} className="flex items-center" style={{ gap: 8, fontSize: 13 }}>
                <Chk /> {t}
              </div>
            ))}
            <label className="flex flex-col" style={{ gap: 4, fontSize: 13, fontWeight: 600, color: "#8a6420" }}>
              Receipt photo
              <input type="file" name="photo" accept="image/*" capture="environment" required style={{ fontSize: 13, color: "#1a1714", maxWidth: "100%" }} />
            </label>
          </div>
        </div>

        <fieldset className="flex flex-col" style={{ margin: 0, padding: 0, border: 0, gap: 8 }}>
          <legend className="k-cap k-cap-b" style={{ padding: "0 0 8px" }}>
            From your receipt
          </legend>
          <div className="grid grid-cols-2" style={{ gap: 8 }}>
            {(
              [
                ["receiptNumber", "Receipt number", "text", "0000-0000-0000"],
                ["storeNumber", "Store number", "text", "0412"],
                ["purchaseDate", "Date", "date", ""],
                ["total", "LBH item price", "text", "38.00"],
              ] as const
            ).map(([n, l, t, ph]) => (
              <label key={n} className="k-cap k-label">
                {l}
                <input className="k-input" style={field} type={t} name={n} placeholder={ph} inputMode={n === "total" ? "decimal" : undefined} />
              </label>
            ))}
          </div>
          <label className="k-cap k-label">
            LBH bottles on it
            <select className="k-input" style={field} name="bottles" defaultValue="1">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        <fieldset className="flex flex-col" style={{ margin: 0, padding: 0, border: 0, gap: 8 }}>
          <legend className="k-cap k-cap-b" style={{ padding: "0 0 8px" }}>
            Pick your mini
          </legend>
          <div className="grid grid-cols-2" style={{ gap: 8 }}>
            {KEY_CONFIG.receipts.minis.map((m, i) => (
              <label key={m} style={{ display: "block" }}>
                <input className="k-sr" type="radio" name="mini" value={m} defaultChecked={i === 1} required />
                <span className="k-mini">{m}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col" style={{ margin: 0, padding: 0, border: 0, gap: 8 }}>
          <legend className="k-cap k-cap-b" style={{ padding: "0 0 8px" }}>
            Ship my mini to
          </legend>
          <label className="k-cap k-label">
            Full name
            <input className="k-input" style={field} name="shipName" autoComplete="name" required />
          </label>
          <label className="k-cap k-label">
            Street address
            <input className="k-input" style={field} name="address1" autoComplete="address-line1" required />
          </label>
          <label className="k-cap k-label">
            Apt, suite (optional)
            <input className="k-input" style={field} name="address2" autoComplete="address-line2" />
          </label>
          <div className="grid" style={{ gridTemplateColumns: "2fr 1fr 1.3fr", gap: 8 }}>
            <label className="k-cap k-label">
              City
              <input className="k-input" style={field} name="city" autoComplete="address-level2" required />
            </label>
            <label className="k-cap k-label">
              State
              <input className="k-input" style={field} name="province" autoComplete="address-level1" maxLength={2} />
            </label>
            <label className="k-cap k-label">
              ZIP
              <input className="k-input" style={field} name="zip" autoComplete="postal-code" inputMode="numeric" required />
            </label>
          </div>
        </fieldset>
        <label className="k-cap k-label">
          Email for tracking
          <input className="k-input" style={field} type="email" name="email" autoComplete="email" placeholder="you@email.com" required />
        </label>
        <div className="flex flex-col" style={{ marginTop: "auto", gap: 8 }}>
          <button type="submit" className="k-pill">
            Send my mini
          </button>
          <div className="flex items-center justify-center" style={{ gap: 6, fontSize: 12, color: "#4f4840", textAlign: "center" }}>
            <InfoDot /> One per receipt, one per person. Terms apply.
          </div>
        </div>
      </form>
    </Shell>
  );
}
