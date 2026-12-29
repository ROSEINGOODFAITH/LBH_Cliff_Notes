"use client";

import { useEffect, useState } from "react";
import { timeLeft } from "@/lib/key/countdown";

/**
 * The endcap week countdown: "6d 7h 12m". The end is KEY_CONFIG.inStoreVideo.week.endsAt,
 * passed in from the server with the server's clock (so the first paint matches), then it
 * ticks every 15 seconds. When it hits zero it shows `overText` (the page reloads into the
 * normal terms on the next visit).
 */
export function Countdown({ endsAt, serverNow, dark, compact, overText = "The endcap week is over." }: { endsAt: string; serverNow: number; dark?: boolean; compact?: boolean; overText?: string }) {
  const end = Date.parse(endsAt);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    // The phone's clock may be off; keep the server's offset.
    const offset = serverNow - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [serverNow]);
  const t = timeLeft(end, now);
  const fg = dark ? "#f2e8d5" : "#1a1714";
  const sub = dark ? "#b3a998" : "#4f4840";
  if (t.over) return <span style={{ fontSize: 14, fontWeight: 600, color: fg }}>{overText}</span>;
  if (compact)
    return (
      <span role="timer" style={{ fontVariantNumeric: "tabular-nums" }}>
        {t.d}d {t.h}h {t.m}m left
      </span>
    );
  const cell = (v: number, unit: string) => (
    <span className="flex flex-col items-center" style={{ minWidth: 52, padding: "6px 4px", borderRadius: 12, background: dark ? "rgba(242,232,213,.08)" : "#f5f1ea" }}>
      <span className="k-ser" style={{ fontSize: 28, lineHeight: "30px", color: fg, fontVariantNumeric: "tabular-nums" }}>{v}</span>
      <span style={{ fontSize: 11, letterSpacing: ".06em", textTransform: "uppercase", color: sub }}>{unit}</span>
    </span>
  );
  return (
    <span role="timer" aria-label={`${t.d} days, ${t.h} hours and ${t.m} minutes left`} className="flex" style={{ gap: 6 }}>
      {cell(t.d, t.d === 1 ? "day" : "days")}
      {cell(t.h, t.h === 1 ? "hour" : "hours")}
      {cell(t.m, "min")}
    </span>
  );
}
