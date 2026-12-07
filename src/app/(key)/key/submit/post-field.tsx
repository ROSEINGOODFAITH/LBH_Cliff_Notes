"use client";

import { useActionState, useState } from "react";
import { savePostUrlAction, type PostFieldState } from "../actions";

const TT = /^(https?:\/\/)?(www\.|m\.|vm\.|vt\.)?tiktok\.com\/.+/i;
const IG = /^(https?:\/\/)?(www\.|m\.)?(instagram\.com|facebook\.com|fb\.watch)\/(p|reel|reels|tv|watch|share)\/.+/i;

/** One post-URL field: empty → valid (green, Submit →) → submitted (locked, Unlock to edit). */
export function PostField({
  postId,
  platform,
  label,
  initialUrl,
  initialLocked,
}: {
  postId: string;
  platform: "tiktok" | "instagram";
  label: string;
  initialUrl: string | null;
  initialLocked: boolean;
}) {
  const [state, action, pending] = useActionState<PostFieldState | null, FormData>(savePostUrlAction, {
    ok: true,
    message: "",
    url: initialUrl,
    locked: initialLocked,
  });
  const [value, setValue] = useState(initialUrl ?? "");
  const locked = state?.locked ?? false;
  const valid = (platform === "tiktok" ? TT : IG).test(value.trim());
  const cls = locked ? "k-input k-input-locked" : valid ? "k-input k-input-ok" : "k-input";

  return (
    <form action={action} className="flex flex-col gap-1.5">
      <input type="hidden" name="postId" value={postId} />
      <input type="hidden" name="platform" value={platform} />
      <label className="flex items-center justify-between" htmlFor={`f-${platform}`}>
        <span className="k-cap font-semibold">{label}</span>
        <span className="text-[12px]" style={{ color: locked ? "#1a1714" : valid ? "#3f8f4f" : "#6b6259" }}>
          {locked ? "Submitted · locked" : valid ? "Looks right" : "Paste the post link"}
        </span>
      </label>
      <div className="flex items-center gap-2">
        <input
          id={`f-${platform}`}
          name="url"
          className={cls}
          value={value}
          readOnly={locked}
          onChange={(e) => setValue(e.target.value)}
          placeholder={platform === "tiktok" ? "tiktok.com/@you/video/…" : "instagram.com/reel/…"}
          inputMode="url"
        />
        {locked ? (
          <button className="k-pill k-pill-sm k-ghost" name="intent" value="unlock" disabled={pending} type="submit">
            Unlock to edit
          </button>
        ) : (
          <button className="k-pill k-pill-sm" name="intent" value="submit" disabled={!valid || pending} type="submit">
            Submit →
          </button>
        )}
      </div>
      {state?.message && !state.ok && (
        <span role="alert" className="text-[12px]" style={{ color: "#b5532f" }}>
          {state.message}
        </span>
      )}
    </form>
  );
}
