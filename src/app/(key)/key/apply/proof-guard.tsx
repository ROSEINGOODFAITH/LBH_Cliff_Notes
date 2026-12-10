"use client";

import { useEffect, useRef } from "react";

/**
 * Apply form helper: each proof step needs something in it or its
 * "I don't have this" box ticked. This catches a missed step before the
 * page is sent (so photos already picked are not lost). The server checks
 * the same rule again on submit, so the form works the same without it.
 */
export function ProofGuard({ message }: { message: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const filled = (box: Element) =>
      Array.from(box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(".f-fields input, .f-fields textarea")).some((el) => (el instanceof HTMLInputElement && el.type === "file" ? (el.files?.length ?? 0) > 0 : el.value.trim().length > 0));
    const clear = (e: Event) => (e.target as HTMLInputElement).setCustomValidity?.("");
    form.addEventListener("change", clear);
    const onSubmit = (e: SubmitEvent) => {
      // "I don't have proofs yet" skips all three in one tap.
      if (form.querySelector<HTMLInputElement>(".f-skip-all")?.checked) return;
      for (const box of Array.from(form.querySelectorAll(".f-proof"))) {
        const skip = box.querySelector<HTMLInputElement>(".f-skip");
        if (!skip || skip.checked || filled(box)) continue;
        e.preventDefault();
        skip.setCustomValidity(message);
        skip.reportValidity();
        return;
      }
    };
    form.addEventListener("submit", onSubmit);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("change", clear);
    };
  }, [message]);
  return <span ref={ref} hidden />;
}
