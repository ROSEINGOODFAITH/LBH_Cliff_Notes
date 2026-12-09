"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { IconCamera, IconCheck } from "@/components/key/key-icons";

/** Phone photos can be huge. Shrink to this long edge before upload (the reader needs far less), when the browser can. */
const MAX_EDGE = 2000;

async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 1_200_000 || typeof createImageBitmap !== "function") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="k-pill k-gold k-pill-gold" disabled={pending} style={{ height: 58, fontSize: 16 }}>
      {pending ? "Sending…" : "Get my free mini"}
    </button>
  );
}

/**
 * The shopper's one screen: snap the receipt (the phone's camera opens; a
 * photo from the library works too), an email, a mini tile, one button.
 * Nothing to type about the receipt: the reader does that.
 */
export function ReceiptDropForm({
  action,
  word,
  post,
  minis,
  err,
}: {
  action: (fd: FormData) => Promise<void>;
  word: string;
  post: number | null;
  minis: Array<{ name: string; image: string | null }>;
  err: string | null;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const onPick = async (from: HTMLInputElement | null, other: HTMLInputElement | null) => {
    const f = from?.files?.[0];
    if (!from || !f) return;
    if (other) other.value = "";
    setMissing(false);
    setPreview(URL.createObjectURL(f));
    const small = await shrink(f);
    if (small !== f && typeof DataTransfer === "function") {
      try {
        const dt = new DataTransfer();
        dt.items.add(small);
        from.files = dt.files;
      } catch {
        /* keep the original */
      }
    }
  };

  return (
    <form
      action={action}
      className="r-form flex flex-1 flex-col"
      onSubmit={(e) => {
        if (!camRef.current?.files?.length && !pickRef.current?.files?.length) {
          e.preventDefault();
          setMissing(true);
          camRef.current?.closest("label")?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }}
    >
      <input type="hidden" name="word" value={word} />
      {post && <input type="hidden" name="post" value={post} />}

      <div className="flex flex-col" style={{ gap: 8 }}>
        <label className={`r-snap ${preview ? "is-done" : ""} ${missing || err === "photo" ? "is-missing" : ""}`}>
          <input ref={camRef} className="k-sr" type="file" name="photo" accept="image/*" capture="environment" onChange={() => onPick(camRef.current, pickRef.current)} />
          {preview ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Your receipt" className="r-shot" />
              <span className="r-snap-text">
                <span className="r-snap-title">
                  <span className="k-chk" style={{ width: 22, height: 22 }}>
                    <IconCheck label="Added" quiet size={13} tone="current" strokeWidth={2.6} />
                  </span>
                  Receipt added
                </span>
                <span className="r-snap-sub">Tap to retake</span>
              </span>
            </>
          ) : (
            <>
              <span className="r-cam">
                <IconCamera label="Camera" quiet size={30} />
              </span>
              <span className="r-snap-text" style={{ alignItems: "center", textAlign: "center" }}>
                <span className="r-snap-title">Snap your receipt</span>
                <span className="r-snap-sub">Show the LBH line, the store and the date.</span>
              </span>
            </>
          )}
        </label>
        <label className="r-alt">
          <input ref={pickRef} className="k-sr" type="file" name="photoPick" accept="image/*" onChange={() => onPick(pickRef.current, camRef.current)} />
          or choose a photo
        </label>
        {(missing || err === "photo") && <p className="r-err">{missing ? "Add a photo of your receipt first." : "That photo didn't come through. Try a clear photo of the whole receipt."}</p>}
      </div>

      <label className="r-field">
        <span className="r-legend">Your email</span>
        <input className="k-input r-input" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="you@email.com" required />
        {err === "email" && <span className="r-err">Check your email address.</span>}
      </label>

      <fieldset className="r-field" style={{ margin: 0, padding: 0, border: 0 }}>
        <legend className="r-legend" style={{ padding: 0, marginBottom: 8 }}>
          Pick your free mini
        </legend>
        <div className="r-minis">
          {minis.map((m) => (
            <label key={m.name} className="r-mini-wrap">
              <input className="k-sr" type="radio" name="mini" value={m.name} required />
              <span className="r-mini">
                {m.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.image} alt="" width={30} height={46} />
                )}
                <span>{m.name}</span>
              </span>
            </label>
          ))}
        </div>
        {err === "mini" && <span className="r-err">Tap a mini.</span>}
      </fieldset>

      <div className="flex flex-col" style={{ marginTop: "auto", gap: 10 }}>
        <Submit />
        <p style={{ margin: 0, fontSize: 12, color: "#4f4840", textAlign: "center" }}>One per receipt, one per person. Terms apply.</p>
      </div>
    </form>
  );
}
