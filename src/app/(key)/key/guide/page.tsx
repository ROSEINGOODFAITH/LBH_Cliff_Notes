import Link from "next/link";
import { redirect } from "next/navigation";
import { BackLink, Cap, KeyShell, heroGradient } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { GuideIcon, IconDisc } from "@/components/key/guide-icons";
import { GUIDE } from "@/lib/key/guide";
import { getKeyUser } from "@/lib/key/session";
import { getMemberByClerkId } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

const BACK: Record<string, { href: string; label: string }> = {
  submit: { href: "/key/submit", label: "Back to Submit" },
  card: { href: "/key/card", label: "Back to My Card" },
};

function SectionHead({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <div id={`g${n}`} className="flex flex-col" style={{ gap: 4, scrollMarginTop: 16 }}>
      <Cap className="k-cap-b" style={{ color: "#3a342d" }}>
        {String(n).padStart(2, "0")}
      </Cap>
      <h2 id={`g${n}-h`} className="k-ser" style={{ fontSize: 30, lineHeight: "32px" }}>
        {title}
      </h2>
      <p style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>{sub}</p>
    </div>
  );
}

/**
 * "What not to do": the creator guide. Three skimmable sections and an
 * "Always" strip. No percentages or dollar figures on this page. Open to any
 * signed-in creator, including one who is still onboarding (the last
 * onboarding screen, "Your path", links here).
 */
export default async function GuidePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const sp = await searchParams;
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  const member = await getMemberByClerkId(user.userId);
  const isMember = Boolean(member && member.status !== "onboarding" && member.status !== "removed");
  const lounge = isMember ? await loungeUnread(member!) : { count: 0 };
  const back = isMember ? BACK[sp.from ?? ""] ?? { href: "/key", label: "Back to Home" } : { href: "/key/onboarding?step=4", label: "Back to your path" };
  const g = GUIDE;
  const jump = [g.dont, g.hooks, g.angles];

  return (
    <KeyShell nav={isMember} loungeNew={lounge.count} background={heroGradient(96)}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 22 }}>
        <div className="flex flex-col" style={{ gap: 12, color: "#f2e8d5" }}>
          <div className="flex items-center justify-between">
            <BackLink href={back.href} label={back.label} light />
            <Cap style={{ color: "#b3a998" }}>The guide</Cap>
          </div>
          <h1 className="k-ser" style={{ fontSize: 46, lineHeight: "46px" }}>
            {g.title[0]}
            <span className="k-it k-goldt">{g.title[1]}</span>
            {g.title[2]}
          </h1>
          <p style={{ fontSize: 15, lineHeight: "22px", color: "#cfc5b4" }}>{g.intro}</p>
        </div>

        <nav aria-label="On this page" className="grid grid-cols-3" style={{ gap: 8 }}>
          {jump.map((s) => (
            <a key={s.n} href={`#g${s.n}`} className="k-plain flex flex-col items-center justify-center" style={{ gap: 6, minHeight: 76, padding: "10px 4px", borderRadius: 16, background: "rgba(11,10,9,.78)", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px rgba(230,199,128,.4)", fontSize: 13, fontWeight: 600, textAlign: "center" }}>
              <GuideIcon name={s.icon} size={24} />
              {s.short}
            </a>
          ))}
        </nav>

        {/* 1 · Don't be generic or salesy */}
        <section aria-labelledby="g1-h" className="flex flex-col" style={{ gap: 12 }}>
          <SectionHead n={g.dont.n} title={g.dont.title} sub={g.dont.sub} />
          <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10 }}>
            {g.dont.cards.map((c) => (
              <li key={c.not} className="flex" style={{ gap: 12, background: "#ece6dc", borderRadius: 18, padding: 14 }}>
                <IconDisc name={c.icon} size={40} />
                <div className="flex flex-1 flex-col" style={{ gap: 8, minWidth: 0 }}>
                  <div className="flex flex-col" style={{ gap: 2 }}>
                    <span className="k-cap flex items-center" style={{ gap: 5, color: "#4f4840" }}>
                      <GuideIcon name="cross" size={11} plain strokeWidth={2.2} />
                      Not this
                    </span>
                    <span style={{ fontSize: 14, lineHeight: "20px", color: "#4f4840", textDecoration: "line-through", textDecorationColor: "rgba(79,72,64,.45)" }}>{c.not}</span>
                  </div>
                  <div className="flex flex-col" style={{ gap: 2, borderTop: "1px solid #cfc6b8", paddingTop: 8 }}>
                    <span className="k-cap k-cap-b flex items-center" style={{ gap: 5, color: "#8a6420" }}>
                      <GuideIcon name="check" size={11} plain strokeWidth={2.2} />
                      Try this
                    </span>
                    <span style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{c.tryThis}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 2 · Hooks to test */}
        <section aria-labelledby="g2-h" className="flex flex-col" style={{ gap: 12 }}>
          <SectionHead n={g.hooks.n} title={g.hooks.title} sub={g.hooks.sub} />
          <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10 }}>
            {g.hooks.list.map((h, i) => (
              <li key={h.line} className="flex flex-col" style={{ gap: 8, background: "#0b0a09", color: "#f2e8d5", borderRadius: 18, padding: "14px 16px 8px", boxShadow: "inset 0 0 0 1px rgba(195,154,76,.5)" }}>
                <div className="flex items-center justify-between" style={{ gap: 8 }}>
                  <Cap gold className="k-cap-b">
                    {String(i + 1).padStart(2, "0")} · {h.feel}
                  </Cap>
                  <Cap style={{ color: "#b3a998", textAlign: "right" }}>{h.scent}</Cap>
                </div>
                <p className="k-ser k-it" style={{ margin: 0, fontSize: 23, lineHeight: "27px" }}>
                  “{h.line}”
                </p>
                <CopyButton text={h.line} label="Copy hook" className="k-plain" style={{ alignSelf: "flex-end", height: 44, padding: "0 4px", border: 0, background: "none", color: "#e6c780", fontSize: 13, fontWeight: 600, cursor: "pointer" }} />
              </li>
            ))}
          </ol>
        </section>

        {/* 3 · Angles and perspectives */}
        <section aria-labelledby="g3-h" className="flex flex-col" style={{ gap: 12 }}>
          <SectionHead n={g.angles.n} title={g.angles.title} sub={g.angles.sub} />
          <ul className="grid grid-cols-2" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10 }}>
            {g.angles.list.map((a) => (
              <li key={a.name} className="flex flex-col" style={{ gap: 8, background: "#ece6dc", borderRadius: 18, padding: 14, minWidth: 0 }}>
                <IconDisc name={a.icon} size={40} />
                <span className="k-ser k-it" style={{ fontSize: 21, lineHeight: "23px" }}>
                  {a.name}
                </span>
                <span style={{ fontSize: 13, lineHeight: "18px", color: "#3a342d" }}>{a.line}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-center" style={{ gap: 6, fontSize: 13, lineHeight: "18px", color: "#3a342d" }}>
            <GuideIcon name="check" size={13} plain strokeWidth={2} style={{ color: "#8a6420" }} />
            {g.angles.note}
          </p>
        </section>

        {/* Always */}
        <section aria-label={g.always.title} className="flex flex-col" style={{ gap: 10, background: "#0b0a09", color: "#f2e8d5", borderRadius: 20, padding: "14px 16px 16px", border: "1.5px solid #c39a4c", boxShadow: "0 0 22px rgba(255,212,130,.3)" }}>
          <Cap gold className="k-cap-b">
            {g.always.title}
          </Cap>
          <ul className="grid grid-cols-3" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
            {g.always.items.map((a) => (
              <li key={a.line} className="flex flex-col items-center text-center" style={{ gap: 8, fontSize: 13, lineHeight: "17px", minWidth: 0 }}>
                <GuideIcon name={a.icon} size={26} />
                {a.line}
              </li>
            ))}
          </ul>
        </section>

        <Link href={isMember ? "/key/submit" : back.href} className="k-pill" style={{ marginTop: "auto" }}>
          {isMember ? "Submit a post" : "Back to your path"}
        </Link>
      </main>
    </KeyShell>
  );
}
