"use client";

import { useEffect, useRef } from "react";
import { parseHandleInput } from "@/lib/key/handles";

/**
 * Waitlist form helper. When someone pastes a TikTok or Instagram profile
 * link into the handle box, it is cut down to "@handle" and the TikTok /
 * Instagram choice flips to match, so they can see we understood it. It only
 * tidies what is on screen: the server reads the box the same way on submit,
 * so the form works the same with this switched off.
 */
export function HandleSniffer() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    const box = form?.querySelector<HTMLInputElement>('input[name="handle"]');
    if (!form || !box) return;
    const tidy = () => {
      const chosen = form.querySelector<HTMLInputElement>('input[name="platform"]:checked')?.value ?? "tiktok";
      const got = parseHandleInput(box.value, chosen);
      if (!got.detected || !got.handle) return;
      box.value = `@${got.handle}`;
      const radio = form.querySelector<HTMLInputElement>(`input[name="platform"][value="${got.platform}"]`);
      if (radio) radio.checked = true;
    };
    const onPaste = () => setTimeout(tidy, 0);
    box.addEventListener("paste", onPaste);
    box.addEventListener("change", tidy);
    box.addEventListener("blur", tidy);
    return () => {
      box.removeEventListener("paste", onPaste);
      box.removeEventListener("change", tidy);
      box.removeEventListener("blur", tidy);
    };
  }, []);
  return <span ref={ref} hidden />;
}
