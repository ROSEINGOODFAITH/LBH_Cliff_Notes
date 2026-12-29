"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ENDCAP_DOORS, findEndcapStores } from "@/lib/key/endcap-doors";

/**
 * The endcap store finder: one box (ZIP, city or state), the matching stores underneath.
 * Empty box = every endcap store. A ZIP with no store in it shows the nearest by ZIP.
 * Each store opens the in-store video step with that store already picked.
 */
export function EndcapFinder() {
  const [q, setQ] = useState("");
  const results = useMemo(() => findEndcapStores(q), [q]);
  const zipNear = /^\d{5}$/.test(q.trim()) && results.length > 0 && !results.some((d) => d.zip === q.trim());
  return (
    <div className="flex flex-col" style={{ gap: 10 }}>
      <label className="k-cap k-label" htmlFor="endcap-q">
        ZIP, city or state
      </label>
      <input
        id="endcap-q"
        className="k-input"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="e.g. 85250 or Phoenix"
        inputMode="search"
        autoComplete="postal-code"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        style={{ fontSize: 16 }}
        aria-describedby="endcap-count"
      />
      <span id="endcap-count" aria-live="polite" style={{ fontSize: 13, color: "#4f4840" }}>
        {!q.trim() ? `All ${ENDCAP_DOORS.length} endcap stores` : !results.length ? "No endcap store matches that. Try a ZIP, a city or a state." : zipNear ? "No endcap in that ZIP. Closest ones:" : `${results.length} ${results.length === 1 ? "store" : "stores"}`}
      </span>
      <ul aria-label="Endcap stores" className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8 }}>
        {results.map((d) => (
          <li key={d.num} className="flex items-center" style={{ gap: 10, padding: "10px 10px 10px 14px", borderRadius: 16, background: "#f5f1ea" }}>
            <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 15, fontWeight: 600, color: "#1a1714" }}>
                {d.city}, {d.state}
              </span>
              <span style={{ fontSize: 13, lineHeight: "18px", color: "#3a342d", overflowWrap: "anywhere" }}>
                {d.street} · {d.zip}
              </span>
              <span style={{ fontSize: 12, color: "#4f4840" }}>Ulta #{d.num}</span>
            </span>
            <Link href={`/key/submit?store=${encodeURIComponent(d.num)}#instore`} className="k-plain k-gold flex items-center justify-center" style={{ flexShrink: 0, height: 44, padding: "0 14px", borderRadius: 9999, fontSize: 13, fontWeight: 600, color: "#1a1714" }}>
              Film here
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
