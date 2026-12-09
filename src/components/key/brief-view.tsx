import Link from "next/link";
import { BackLink, Cap, KeyShell, heroGradient } from "./key-ui";
import type { Brief } from "@/lib/key/briefs";

/**
 * A creator brief (/key/brief), in the Drop page's look: black-to-gold hero,
 * the title in serif with the last word in italic, then skimmable blocks on
 * greige. Rules are a short bold list, hooks are cards (gold small-caps label
 * + example), and one button at the bottom. Pass a brief already filled in
 * by renderBrief().
 */
/** Keeps hyphenated words ("E-Mochi") on one line. */
function keepWhole(text: string) {
  return text.split(/(\S+-\S+)/).map((part, i) =>
    i % 2 ? (
      <span key={i} style={{ whiteSpace: "nowrap" }}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export function BriefView({ brief, loungeNew, onboarding }: { brief: Brief; loungeNew: number; /** Opened from onboarding's last step: back goes there, no bottom nav. */ onboarding?: boolean }) {
  const words = brief.title.trim().split(/\s+/);
  const h2 = (text: string, id: string) => (
    <h2 id={id} className="k-ser k-it" style={{ fontSize: 26, lineHeight: "30px", color: "#1a1714" }}>
      {text}
    </h2>
  );
  const plainList = (items: string[]) => (
    <ul className="flex flex-col" style={{ margin: 0, padding: "4px 16px", listStyle: "none", background: "#ece6dc", borderRadius: 20 }}>
      {items.map((t, i) => (
        <li key={i} className="flex" style={{ gap: 10, padding: "12px 0", borderTop: i ? "1px solid #cfc6b8" : undefined, fontSize: 15, lineHeight: "21px" }}>
          <span aria-hidden="true" style={{ flexShrink: 0, width: 6, height: 6, marginTop: 8, borderRadius: 9999, background: "#b48a3e" }} />
          <span>{keepWhole(t)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <KeyShell nav={!onboarding} loungeNew={loungeNew} background={heroGradient(150, [205, 255, 295, 325, 345])}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          {onboarding ? <BackLink href="/key/onboarding?step=4" label="Back to Your path" light /> : <BackLink href="/key" label="Back to Home" light />}
          <Cap style={{ color: "#b3a998" }}>Members only</Cap>
        </div>
        <div className="flex flex-col text-center" style={{ gap: 6 }}>
          <Cap gold style={{ fontSize: 11 }}>
            {brief.kicker}
          </Cap>
          <h1 className="k-ser" style={{ fontSize: 56, lineHeight: "54px" }}>
            {words.length > 1 ? (
              <>
                {words.slice(0, -1).join(" ")} <span className="k-it">{words[words.length - 1]}</span>
              </>
            ) : (
              <span className="k-it">{brief.title}</span>
            )}
          </h1>
        </div>

        <div className="flex flex-col" style={{ color: "#1a1714", gap: 26, paddingTop: 70 }}>
          <p className="text-center" style={{ fontSize: 17, lineHeight: "25px", color: "#3a342d", margin: 0 }}>
            {brief.lead}
          </p>

          {/* The only rules: a short bold list on black, the one card that should stop the eye. */}
          <section aria-labelledby="b-rules" className="flex flex-col" style={{ gap: 10 }}>
            {h2(brief.rules.title, "b-rules")}
            <ul className="flex flex-col" style={{ margin: 0, padding: "6px 18px", listStyle: "none", background: "#0b0a09", color: "#f2e8d5", borderRadius: 20, border: "1.5px solid #c39a4c", boxShadow: "0 0 22px rgba(255,212,130,.3)" }}>
              {brief.rules.items.map((r, i) => (
                <li key={i} className="flex" style={{ gap: 12, padding: "12px 0", borderTop: i ? "1px solid #2e2924" : undefined }}>
                  <span className="k-ser k-it" aria-hidden="true" style={{ fontSize: 22, lineHeight: "22px", color: "#e6c780", width: 12, flexShrink: 0 }}>
                    {i + 1}
                  </span>
                  <span className="flex flex-col" style={{ gap: 2 }}>
                    <b style={{ fontSize: 17, lineHeight: "22px" }}>{r.rule}</b>
                    {r.note && <span style={{ fontSize: 14, lineHeight: "20px", color: "#cfc5b4" }}>{r.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Hooks: one card each, the label in gold small caps and the example under it. */}
          <section aria-labelledby="b-hooks" className="flex flex-col" style={{ gap: 10 }}>
            {h2(brief.hooks.title, "b-hooks")}
            <p style={{ margin: 0, fontSize: 15, lineHeight: "21px", color: "#3a342d" }}>{brief.hooks.intro}</p>
            <ul className="grid" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
              {brief.hooks.items.map((h) => (
                <li key={h.label} className="flex flex-col" style={{ gap: 5, padding: "12px 16px 13px", background: "#ece6dc", borderRadius: 16 }}>
                  <span className="k-cap k-cap-b" style={{ color: "#8a6420", fontSize: 11 }}>
                    {h.label}
                  </span>
                  <span style={{ fontSize: 15, lineHeight: "21px", color: "#1a1714", fontStyle: h.quoted ? undefined : "italic" }}>{h.quoted ? `"${h.example}"` : h.example}</span>
                </li>
              ))}
            </ul>
            <p className="k-ser k-it" style={{ margin: "4px 0 0", padding: "2px 0 2px 14px", borderLeft: "2px solid #b48a3e", fontSize: 20, lineHeight: "25px", color: "#1a1714" }}>
              {brief.hooks.test}
            </p>
          </section>

          <section aria-labelledby="b-basics" className="flex flex-col" style={{ gap: 10 }}>
            {h2(brief.basics.title, "b-basics")}
            {plainList(brief.basics.items)}
          </section>

          <section aria-labelledby="b-send" className="flex flex-col" style={{ gap: 10 }}>
            {h2(brief.sendBack.title, "b-send")}
            {plainList(brief.sendBack.items)}
          </section>

          <section aria-labelledby="b-paid" className="flex flex-col" style={{ gap: 10 }}>
            {h2(brief.paid.title, "b-paid")}
            {plainList(brief.paid.items)}
          </section>
        </div>

        <div className="flex flex-col" style={{ marginTop: "auto", paddingTop: 6, gap: 8 }}>
          <Link href={brief.cta.href} className="k-pill">
            {brief.cta.label}
          </Link>
        </div>
      </main>
    </KeyShell>
  );
}
