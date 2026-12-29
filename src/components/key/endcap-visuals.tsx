import type { ReactNode } from "react";
import { GuideIcon, type GuideIconName } from "./guide-icons";
import { ENDCAP_FILM_TILES, ENDCAP_HOOKS } from "@/lib/key/endcap-doors";

/**
 * The endcap deal as pictures (David, Dec 28 2026: "show the deal, don't write it"). Used by the
 * endcap page (/key/endcaps) and the fast-pass page, so each thing is drawn once and reads the same.
 * Server-safe: no state, inline SVG only.
 */

const STEPS: Array<{ icon: GuideIconName; text: string }> = [
  { icon: "pin", text: "Find a store" },
  { icon: "camera", text: "Film it" },
  { icon: "upload", text: "Send it in" },
];

/** The deal: the price huge, "per video" small, the time left, and the three steps as icons. */
export function DealHero({ bonus, max, countdown, linkLine }: { bonus: string; max: number; countdown?: ReactNode; linkLine?: string }) {
  return (
    <section aria-label="The deal" className="flex flex-col" style={{ gap: 14, padding: "16px 16px 14px", borderRadius: 22, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px rgba(230,199,128,.35)" }}>
      <div className="flex items-end justify-between" style={{ gap: 10 }}>
        <span className="flex items-baseline" style={{ gap: 8 }}>
          <span className="k-ser k-goldt" style={{ fontSize: 72, lineHeight: "64px" }}>
            {bonus}
          </span>
          <span className="flex flex-col" style={{ gap: 2, fontSize: 14, lineHeight: "17px", fontWeight: 600 }}>
            <span>per video</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: "#b3a998" }}>up to {max}</span>
          </span>
        </span>
        {countdown && (
          <span className="flex flex-col items-end" style={{ gap: 2, fontSize: 13, fontWeight: 600, color: "#e6c780", textAlign: "right" }}>
            <span className="k-cap" style={{ color: "#b3a998" }}>Ends in</span>
            {countdown}
          </span>
        )}
      </div>
      <ol className="grid grid-cols-3" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
        {STEPS.map((s, i) => (
          <li key={s.text} className="flex flex-col items-center" style={{ gap: 6, padding: "10px 4px", borderRadius: 14, background: "rgba(242,232,213,.07)", textAlign: "center" }}>
            <GuideIcon name={s.icon} size={26} />
            <span style={{ fontSize: 13, lineHeight: "16px", fontWeight: 600 }}>
              <span className="k-sr">Step {i + 1}: </span>
              {s.text}
            </span>
          </li>
        ))}
      </ol>
      {linkLine && (
        <span className="flex items-center" style={{ gap: 8, fontSize: 13, lineHeight: "18px", color: "#e6dccb" }}>
          <GuideIcon name="link" size={18} />
          {linkLine}
        </span>
      )}
    </section>
  );
}

/** What to film: three icon tiles, a few words each. */
export function FilmTiles({ dark }: { dark?: boolean }) {
  return (
    <ul aria-label="What to film" className="grid grid-cols-3" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
      {ENDCAP_FILM_TILES.map((t) => (
        <li key={t.title} className="flex flex-col items-center" style={{ gap: 6, padding: "12px 6px", borderRadius: 14, background: dark ? "rgba(11,10,9,.6)" : "#f5f1ea", textAlign: "center" }}>
          <GuideIcon name={t.icon} size={28} plain={!dark} style={dark ? undefined : { color: "#8a6420" }} />
          <span style={{ fontSize: 13, lineHeight: "16px", fontWeight: 600, color: dark ? "#f2e8d5" : "#1a1714" }}>{t.title}</span>
          <span style={{ fontSize: 12, lineHeight: "15px", color: dark ? "#b3a998" : "#4f4840" }}>{t.line}</span>
        </li>
      ))}
    </ul>
  );
}

/** A tap-to-open row (closed by default): the label, a chevron, and whatever is inside. */
export function TapOpen({ label, icon, dark, children }: { label: string; icon?: GuideIconName; dark?: boolean; children: ReactNode }) {
  return (
    <details style={{ borderRadius: 14, background: dark ? "rgba(11,10,9,.6)" : "#ece6dc" }}>
      <summary className="k-tap flex items-center" style={{ gap: 10, minHeight: 48, padding: "0 14px", fontSize: 14, fontWeight: 600, color: dark ? "#f2e8d5" : "#1a1714" }}>
        {icon && <GuideIcon name={icon} size={20} plain={!dark} style={dark ? undefined : { color: "#8a6420" }} />}
        <span className="flex-1">{label}</span>
        <GuideIcon name="chevron" size={14} plain strokeWidth={2} style={{ color: dark ? "#e6c780" : "#8a6420" }} />
      </summary>
      <div className="flex flex-col" style={{ gap: 8, padding: "0 12px 12px" }}>{children}</div>
    </details>
  );
}

/** Hook ideas, behind a tap. */
export function HookIdeas({ dark }: { dark?: boolean }) {
  return (
    <TapOpen label="Hook ideas" icon="hook" dark={dark}>
      {ENDCAP_HOOKS.map((h) => (
        <span key={h} style={{ padding: "10px 12px", borderRadius: 12, background: dark ? "rgba(242,232,213,.08)" : "#f5f1ea", fontSize: 14, lineHeight: "20px", color: dark ? "#e6dccb" : "#3a342d" }}>
          &ldquo;{h}&rdquo;
        </span>
      ))}
      <span style={{ fontSize: 12, lineHeight: "17px", color: dark ? "#b3a998" : "#4f4840" }}>Or any hook you like.</span>
    </TapOpen>
  );
}

/** "What to film", behind a tap: the three tiles. */
export function FilmGuide() {
  return (
    <TapOpen label="What to film" icon="camera">
      <FilmTiles />
    </TapOpen>
  );
}
