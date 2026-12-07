"use client";

import { useState } from "react";

export function CopyButton({ text, label = "Copy", className = "k-pill" }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          window.prompt("Copy this:", text);
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** Web Share API with copy fallback. */
export function ShareButton({ url, title, text, className = "k-pill" }: { url: string; title: string; text: string; className?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
        if (nav.share) {
          try {
            await nav.share({ url, title, text });
            return;
          } catch {
            /* cancelled — fall through to copy */
          }
        }
        try {
          await navigator.clipboard.writeText(url);
          setMsg("Link copied");
        } catch {
          window.prompt("Copy this link:", url);
        }
        setTimeout(() => setMsg(null), 1600);
      }}
    >
      {msg ?? "Share"}
    </button>
  );
}
