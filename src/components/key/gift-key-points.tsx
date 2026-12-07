import { GuideIcon } from "@/components/key/guide-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { inStoreDoorCount, inStoreFinePrint } from "@/lib/key/instore";

/**
 * Two small pieces of the in-store video bonus, shared by Submit, The details
 * and the "Film inside Ulta" stop of Your path: the store locator link and the
 * rules behind a tap. (The three "key points" that used to sit on the gift box
 * step of onboarding are gone: "Pick your scent" and "Your path" replaced them.)
 */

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

/** The in-store video rules, behind a tap (`open` shows them straight away, for a spot that is already behind a tap). */
export function InStoreFinePrint({ label = "The fine print", open }: { label?: string; open?: boolean }) {
  return (
    <details open={open}>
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
