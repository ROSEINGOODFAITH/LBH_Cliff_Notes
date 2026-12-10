"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { fitWithin, uploadTooBig } from "@/lib/key/apply-upload";

/**
 * The apply form's submit button (Dec 9 2026): "Sending…" and disabled while
 * the form is on its way (no double submit). Its words follow the proofs, in
 * CSS (apply.css), so they are right before the page's script has loaded:
 * "Start my trial" when "I don't have proofs yet" is on or all three proofs
 * are skipped, "Submit for approval" otherwise.
 */
export function ApplySubmit({ approve, trial, sending }: { approve: string; trial: string; sending: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="k-pill f-submit" disabled={pending} aria-busy={pending}>
      {pending ? (
        sending
      ) : (
        <>
          <span className="f-lbl-approve">{approve}</span>
          <span className="f-lbl-trial">{trial}</span>
        </>
      )}
    </button>
  );
}

/** Long edge and JPEG quality for a proof screenshot after it is shrunk. */
const MAX_EDGE = 1600;
const QUALITY = 0.8;

async function decode(file: File): Promise<{ src: CanvasImageSource; width: number; height: number; done: () => void } | null> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { src: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
  } catch {
    /* older Safari: fall back to an <img> */
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

/** A screenshot shrunk to MAX_EDGE px as a JPEG. Anything it cannot read (or that would not get smaller) is kept as it is. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") return file;
  const pic = await decode(file);
  if (!pic) return file;
  try {
    const { width, height } = fitWithin(pic.width, pic.height, MAX_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // a see-through PNG becomes white, not black, as a JPEG
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(pic.src, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", QUALITY));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "screenshot"}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
  } catch {
    return file;
  } finally {
    pic.done();
  }
}

/**
 * Proof screenshots are shrunk in the browser as soon as they are picked
 * (canvas → JPEG, 1600px long edge), so two phone screenshots never take the
 * form past Vercel's request limit (a raw 413). If the files are still too
 * big together, the form is not sent: a plain message says so instead. With
 * "I don't have proofs yet" on, the hidden screenshots are not sent at all.
 * The server still checks every file (type and size).
 */
export function ShrinkUploads({ maxTotalBytes, tooBig }: { maxTotalBytes: number; tooBig: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const working = new Set<Promise<void>>();
    const fileInputs = () => Array.from(form.querySelectorAll<HTMLInputElement>('.f-proof input[type="file"]'));
    const skipAll = () => Boolean(form.querySelector<HTMLInputElement>(".f-skip-all")?.checked);

    const onChange = (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (input.type !== "file" || !input.files?.length) {
        setMsg(null);
        return;
      }
      setMsg(null);
      const original = input.files[0];
      const job = shrink(original)
        .then((small) => {
          // Only swap if they have not picked another file meanwhile.
          if (small === original || input.files?.[0] !== original || typeof DataTransfer === "undefined") return;
          const dt = new DataTransfer();
          dt.items.add(small);
          input.files = dt.files;
        })
        .catch(() => undefined)
        .finally(() => working.delete(job));
      working.add(job);
    };

    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      if (skipAll()) {
        for (const f of fileInputs()) f.value = "";
        return;
      }
      if (working.size > 0) {
        // Still shrinking a screenshot: wait for it, then send.
        e.preventDefault();
        const submitter = e.submitter instanceof HTMLElement ? e.submitter : undefined;
        void Promise.all(Array.from(working)).then(() => form.requestSubmit(submitter as HTMLButtonElement | undefined));
        return;
      }
      const sizes = fileInputs().flatMap((f) => Array.from(f.files ?? []).map((x) => x.size));
      if (uploadTooBig(sizes, maxTotalBytes)) {
        e.preventDefault();
        setMsg(tooBig);
        ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };
    form.addEventListener("change", onChange);
    form.addEventListener("submit", onSubmit);
    return () => {
      form.removeEventListener("change", onChange);
      form.removeEventListener("submit", onSubmit);
    };
  }, [maxTotalBytes, tooBig]);
  return (
    <span ref={ref} role="alert" className="f-upload-msg" hidden={!msg}>
      {msg}
    </span>
  );
}
