import Link from "next/link";
import type { ReactNode } from "react";
import { GuideIcon, IconDisc, type GuideIconName } from "@/components/key/guide-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { rateLabel } from "@/lib/key/rates";
import { inStoreBonusLabel, inStoreDoorCount, inStoreFinePrint } from "@/lib/key/instore";

function Point({ icon, title, children }: { icon: GuideIconName; title: string; children: ReactNode }) {
  return (
    <li className="flex" style={{ gap: 12, background: "#ece6dc", borderRadius: 18, padding: 14 }}>
      <IconDisc name={icon} />
      <div className="flex flex-1 flex-col" style={{ gap: 6, minWidth: 0 }}>
        <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{title}</span>
        {children}
      </div>
    </li>
  );
}

const sub = { fontSize: 13, lineHeight: "18px", color: "#3a342d" } as const;

/** "Find your store": the public store locator on the website, in a new tab. */
export function FindYourStore({ dark }: { dark?: boolean }) {
  const count = inStoreDoorCount();
  return (
    <span className="flex flex-wrap items-center" style={{ gap: "0 8px", fontSize: 13 }}>
      <a href={KEY_CONFIG.inStoreVideo.storeLocatorUrl} target="_blank" rel="noopener noreferrer" className="k-plain k-u flex items-center" style={{ gap: 5, minHeight: 44, fontWeight: 600, color: dark ? "#e6c780" : "#8a6420" }}>
        <GuideIcon name="pin" size={15} plain />
        Find your store
        <span className="k-sr"> (opens in a new tab)</span>
      </a>
      {count > 0 && <span style={{ color: dark ? "#b3a998" : "#4f4840" }}>{count.toLocaleString("en-US")} stores</span>}
    </span>
  );
}

/** The $200 rules, behind a tap. */
export function InStoreFinePrint({ label = "The fine print" }: { label?: string }) {
  return (
    <details>
      <summary className="flex items-center" style={{ gap: 6, minHeight: 44, fontSize: 13, fontWeight: 600, color: "#8a6420", cursor: "pointer" }}>
        {label}
        <GuideIcon name="chevron" size={12} plain strokeWidth={2} style={{ transform: "rotate(90deg)" }} />
      </summary>
      <ul className="flex flex-col" style={{ margin: 0, padding: "0 0 4px", listStyle: "none", gap: 6 }}>
        {inStoreFinePrint().map((line) => (
          <li key={line} className="flex" style={{ gap: 8, ...sub }}>
            <GuideIcon name="check" size={13} plain strokeWidth={2} style={{ marginTop: 3, color: "#8a6420" }} />
            {line}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Onboarding step 2 (the gift box): three things to know, an icon and a few
 * words each, plus the way into the "What not to do" guide. By David's request
 * this is one of the few creator screens that shows the percentages: your
 * link vs an Ulta receipt, and the in-store video bonus. They show whether
 * the creator takes the box or skips it; earning does not depend on the box.
 */
export function GiftKeyPoints({ rates }: { /** This creator's own rates, when the team set them. Defaults to the standard rates. */ rates?: { link: number; ulta: number } } = {}) {
  const c = KEY_CONFIG;
  const ways: Array<{ icon: GuideIconName; rate: string; name: string; line: string }> = [
    { icon: "link", rate: rateLabel(rates?.link ?? c.commissionRate), name: "Your link", line: "of every sale through your link" },
    { icon: "receipt", rate: rateLabel(rates?.ulta ?? c.ultaReceiptCommissionRate), name: "Ulta receipt", line: "a fan buys in store and uploads it on your page" },
  ];
  return (
    <section aria-label="Three things to know" className="flex flex-col" style={{ gap: 10 }}>
      <span className="k-cap k-cap-b k-mute">Three things to know</span>
      <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10 }}>
        <Point icon="box" title="Your Ulta announcement box">
          <span style={sub}>We&apos;re in Ulta stores now. This box is how we announce it. A gift, on the House.</span>
        </Point>
        <Point icon="link" title="Post about it. Two ways you earn">
          <div className="grid grid-cols-2" style={{ gap: 8 }}>
            {ways.map((w) => (
              <div key={w.name} className="flex flex-col" style={{ gap: 2, padding: "10px 10px 12px", borderRadius: 14, background: "#0b0a09", color: "#f2e8d5", minWidth: 0 }}>
                <span className="flex items-center" style={{ gap: 6, fontSize: 12, color: "#cfc5b4" }}>
                  <GuideIcon name={w.icon} size={15} />
                  {w.name}
                </span>
                <span className="k-ser k-goldt" style={{ fontSize: 38, lineHeight: "40px" }}>
                  {w.rate}
                </span>
                <span style={{ fontSize: 12, lineHeight: "16px", color: "#cfc5b4" }}>{w.line}</span>
              </div>
            ))}
          </div>
        </Point>
        <Point icon="camera" title="Film inside Ulta">
          <span style={sub}>
            Post a video filmed inside {c.inStoreVideo.selectStores}. We pay a <b style={{ color: "#1a1714" }}>{inStoreBonusLabel()} bonus</b>.
          </span>
          <FindYourStore />
          <InStoreFinePrint />
        </Point>
      </ol>
      <Link href="/key/guide" className="k-plain flex items-center" style={{ gap: 12, minHeight: 64, padding: "10px 14px", borderRadius: 18, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px rgba(195,154,76,.6)" }}>
        <GuideIcon name="book" size={24} />
        <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>What not to do</span>
          <span style={{ fontSize: 12, color: "#b3a998" }}>The guide. Hooks, angles, two minutes.</span>
        </span>
        <GuideIcon name="chevron" size={16} />
      </Link>
    </section>
  );
}
