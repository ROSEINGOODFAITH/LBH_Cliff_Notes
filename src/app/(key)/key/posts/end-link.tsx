"use client";

import { useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { IconPower } from "@/components/key/key-icons";
import { endPostLinkAction } from "./actions";

function Confirm() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="k-pill" disabled={pending} aria-disabled={pending}>
      {pending ? "Ending…" : "End link"}
    </button>
  );
}

/**
 * "End link" for one live post: a button that opens a plain-words confirmation
 * (a native modal dialog: focus moves in, Esc and "Keep it on" close it).
 * Nothing changes until "End link" inside the dialog is pressed.
 */
export function EndLink({ postId, link, code, until, view }: { postId: string; link: string; code: string; /** Last day it can be turned back on ("Dec 26"), if the code has an end date. */ until: string | null; view: { tab: string; sort: string; n: number } }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const body = useId();
  return (
    <>
      <button type="button" className="p-btn p-btn-end" aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>
        <IconPower label="End link" quiet size={18} tone="current" />
        End link
      </button>
      <dialog ref={ref} className="p-dialog" aria-labelledby={title} aria-describedby={body}>
        <span className="p-dialog-orb">
          <IconPower label="End link" quiet size={24} />
        </span>
        <h2 id={title} className="k-ser" style={{ fontSize: 30, lineHeight: "34px" }}>
          End this <span className="k-it">link?</span>
        </h2>
        <p className="k-mono p-dialog-what">
          {link} · {code}
        </p>
        <div id={body} className="flex flex-col" style={{ gap: 8 }}>
          <p>People using this link or code stop getting the discount. New sales stop counting for this post.</p>
          <p>
            <b>Sales already made stay yours.</b>
          </p>
          <p className="p-dialog-fine">{until ? `You can turn it back on until ${until}.` : "You can turn it back on later."}</p>
        </div>
        <form action={endPostLinkAction} className="flex flex-col" style={{ gap: 8, marginTop: 4 }}>
          <input type="hidden" name="postId" value={postId} />
          <input type="hidden" name="tab" value={view.tab} />
          <input type="hidden" name="sort" value={view.sort} />
          <input type="hidden" name="n" value={view.n} />
          <Confirm />
          <button type="button" className="k-pill k-ghost" autoFocus onClick={() => ref.current?.close()}>
            Keep it on
          </button>
        </form>
      </dialog>
    </>
  );
}
