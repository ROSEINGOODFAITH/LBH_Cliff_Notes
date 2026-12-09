"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useFormStatus } from "react-dom";

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt("Copy this:", text);
    return false;
  }
}

export function CopyButton({ text, label = "Copy", className = "k-pill", style, children }: { text: string; label?: string; className?: string; style?: CSSProperties; children?: React.ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      style={style}
      onClick={async () => {
        if (await copy(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        }
      }}
    >
      {children}
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}

/** Download the QR tag as an SVG file. */
export function SaveQrButton({ targetId, filename }: { targetId: string; filename: string }) {
  return (
    <button
      type="button"
      style={{ flex: 1, height: 46, border: "1px solid #1a1714", borderRadius: 9999, background: "none", color: "#1a1714", fontSize: 14, fontWeight: 500, cursor: "pointer" }}
      onClick={() => {
        const svg = document.getElementById(targetId)?.querySelector("svg");
        if (!svg) return;
        const clone = svg.cloneNode(true) as SVGElement;
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        clone.setAttribute("width", "600");
        clone.setAttribute("height", "600");
        const url = URL.createObjectURL(new Blob([clone.outerHTML], { type: "image/svg+xml" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2_000);
      }}
    >
      Save tag QR
    </button>
  );
}

const tile: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: 0, border: 0, background: "none", fontSize: 11, color: "#1a1714", cursor: "pointer", textDecoration: "none" };
const icon = (bg: string, color = "#fff"): CSSProperties => ({ display: "flex", alignItems: "center", justifyContent: "center", width: 52, height: 52, borderRadius: 16, background: bg, color });
const S = { width: 22, height: 22, viewBox: "0 0 22 22", fill: "none", stroke: "currentColor", strokeWidth: 1.7, "aria-hidden": true } as const;

/**
 * Share menu for a one-time Key link: Messages (sms:), Instagram and TikTok
 * (copy the link, then open the app to paste it in a DM), Copy link, plus the
 * phone's own share sheet when it has one.
 */
export function ShareMenu({ url, text, note }: { url: string; text: string; note: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const say = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 2_400);
  };
  const copyThenOpen = (app: string, href: string) => async () => {
    await copy(url);
    say(`Link copied. Paste it in a ${app} DM.`);
    window.open(href, "_blank", "noopener");
  };
  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <div className="grid grid-cols-4" style={{ gap: 8, paddingTop: 4 }}>
        <a href={`sms:?&body=${encodeURIComponent(`${text} ${url}`)}`} style={tile}>
          <span style={icon("#34c759")}>
            <svg {...S}>
              <path d="M4 5h14v9H9l-4 3v-3H4z" />
            </svg>
          </span>
          Messages
        </a>
        <button type="button" style={tile} onClick={copyThenOpen("Instagram", "https://www.instagram.com/direct/inbox/")}>
          <span style={icon("linear-gradient(45deg,#f9b14b,#e1306c 55%,#833ab4)")}>
            <svg {...S}>
              <rect x="4" y="4" width="14" height="14" rx="4" />
              <circle cx="11" cy="11" r="3.2" />
              <circle cx="15.2" cy="6.8" r=".6" fill="currentColor" />
            </svg>
          </span>
          Instagram
        </button>
        <button type="button" style={tile} onClick={copyThenOpen("TikTok", "https://www.tiktok.com/messages")}>
          <span style={icon("#0b0a09")}>
            <svg {...S}>
              <path d="M12 4v9.5a3 3 0 1 1-3-3M12 4c.4 2.4 2 4 4.5 4.2" />
            </svg>
          </span>
          TikTok
        </button>
        <button
          type="button"
          style={tile}
          onClick={async () => {
            const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
            if (nav.share) {
              try {
                await nav.share({ url, text, title: "A Key to Laurel Bath House" });
                return;
              } catch {
                /* cancelled — fall through to copy */
              }
            }
            if (await copy(url)) say("Link copied.");
          }}
        >
          <span style={icon("#141210", "#e6c780")}>
            <svg {...S}>
              <rect x="7" y="7" width="10" height="11" rx="2" />
              <path d="M14 7V5.5A1.5 1.5 0 0 0 12.5 4h-6A1.5 1.5 0 0 0 5 5.5v8A1.5 1.5 0 0 0 6.5 15H7" />
            </svg>
          </span>
          Copy link
        </button>
      </div>
      <div aria-live="polite" style={{ fontSize: 12, color: "#4f4840", minHeight: 17 }}>
        {msg ?? note}
      </div>
    </div>
  );
}

/**
 * A submit button that sends its form once: a double tap does not send it twice
 * (e.g. "Make my link", which spends a Key each time). Disabled while the form is
 * sending; a form the browser refuses (a required field) can still be sent after fixing it.
 */
export function SubmitOnce({ children, className = "k-pill", style }: { children: React.ReactNode; className?: string; style?: CSSProperties }) {
  const { pending } = useFormStatus();
  const sent = useRef(false);
  useEffect(() => {
    if (!pending) sent.current = false;
  }, [pending]);
  return (
    <button
      type="submit"
      className={className}
      style={style}
      disabled={pending}
      aria-disabled={pending}
      onClick={(e) => {
        if (sent.current) {
          e.preventDefault();
          return;
        }
        const form = e.currentTarget.form;
        if (form && !form.checkValidity()) return;
        sent.current = true;
        // Never lock the button for good if the send never starts.
        setTimeout(() => (sent.current = false), 8_000);
      }}
    >
      {children}
    </button>
  );
}
