"use client";

import { useActionState, useState, type CSSProperties } from "react";
import { savePostUrlAction, type PostFieldState } from "../actions";

const TT = /^(https?:\/\/)?(www\.|m\.|vm\.|vt\.)?tiktok\.com\/.+/i;
const IG = /^(https?:\/\/)?(www\.|m\.)?(instagram\.com|facebook\.com|fb\.watch)\/(p|reel|reels|tv|watch|share)\/.+/i;

const bar: CSSProperties = { display: "flex", alignItems: "center", gap: 10, height: 52, boxSizing: "border-box", padding: "0 6px 0 14px", borderRadius: 14, transition: "all .25s ease" };
const btn: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 40, border: 0, borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: "pointer", flexShrink: 0, transition: "all .25s ease" };
const field: CSSProperties = { flex: 1, minWidth: 0, height: 40, border: 0, background: "transparent", outline: "none", fontFamily: "inherit", fontSize: 16, textOverflow: "ellipsis" };

/**
 * One post-link bar: empty ("Paste") → pasted & valid (green, "Submit →") →
 * submitted (locked, "Unlock"). Unlock puts it back to the green state.
 */
export function PostField({ postId, platform, label, initialUrl, initialLocked, submittedOn }: { postId: string; platform: "tiktok" | "instagram"; label: string; initialUrl: string | null; initialLocked: boolean; submittedOn: string | null }) {
  const [state, action, pending] = useActionState<PostFieldState | null, FormData>(savePostUrlAction, { ok: true, message: "", url: initialUrl, locked: initialLocked, ad: null });
  const [value, setValue] = useState(initialUrl ?? "");
  const locked = state?.locked ?? false;
  const valid = (platform === "tiktok" ? TT : IG).test(value.trim());
  const mode = locked ? "locked" : valid ? "pasted" : "empty";
  const id = `f-${platform}`;

  return (
    <form action={action} className="flex flex-col" style={{ gap: 6 }}>
      <input type="hidden" name="postId" value={postId} />
      <input type="hidden" name="platform" value={platform} />
      <div className="k-cap flex justify-between" style={{ color: "#4f4840", letterSpacing: ".12em" }}>
        <label htmlFor={id}>{label}</label>
        <span aria-live="polite" style={mode === "pasted" ? { color: "#15803d", fontWeight: 600 } : { color: "#4f4840" }}>
          {mode === "locked" ? `Submitted${submittedOn ? ` · ${submittedOn}` : ""}` : mode === "pasted" ? "Ready" : ""}
        </span>
      </div>
      <div
        style={{
          ...bar,
          ...(mode === "empty" ? { background: "#ece6dc", border: "1.5px solid #1a1714" } : mode === "pasted" ? { background: "#dcfce7", border: "1.5px solid #16a34a", boxShadow: "0 0 0 4px rgba(22,163,74,.15)" } : { background: "#cfc8bd", border: "1.5px solid #b9ae9e" }),
        }}
      >
        {mode === "pasted" && (
          <span aria-hidden="true" style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 22, height: 22, borderRadius: 9999, background: "#16a34a", color: "#fff", fontSize: 12, flexShrink: 0 }}>
            ✓
          </span>
        )}
        {mode === "locked" && (
          <span aria-hidden="true" style={{ fontSize: 14, flexShrink: 0, opacity: 0.7 }}>
            🔒
          </span>
        )}
        <input
          id={id}
          name="url"
          value={value}
          readOnly={locked}
          onChange={(e) => setValue(e.target.value)}
          placeholder={`Paste your ${label} link`}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          style={{ ...field, color: mode === "pasted" ? "#14532d" : mode === "locked" ? "#6b6259" : "#1a1714" }}
        />
        {mode === "empty" && (
          <button
            type="button"
            aria-label="Paste link"
            style={{ ...btn, padding: "0 14px", background: "#d9d2c7", color: "#1a1714" }}
            onClick={async () => {
              try {
                const t = await navigator.clipboard.readText();
                if (t) setValue(t.trim());
              } catch {
                document.getElementById(id)?.focus();
              }
            }}
          >
            Paste
          </button>
        )}
        {mode === "pasted" && (
          <button type="submit" name="intent" value="submit" aria-label="Submit link" disabled={pending} style={{ ...btn, padding: "0 14px", background: "#16a34a", color: "#fff" }}>
            {pending ? "…" : "Submit →"}
          </button>
        )}
        {mode === "locked" && (
          <button type="submit" name="intent" value="unlock" aria-label="Unlock to edit" disabled={pending} style={{ ...btn, padding: "0 12px", background: "transparent", color: "#4f4840", border: "1px solid #9a8f80" }}>
            Unlock
          </button>
        )}
      </div>
      {state?.message && !state.ok && (
        <span role="alert" style={{ fontSize: 12, color: "#9a3412" }}>
          {state.message}
        </span>
      )}
    </form>
  );
}
