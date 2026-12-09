"use client";

import { useState } from "react";
import type { TrialBuyOption } from "@/lib/key/filter";

/**
 * Trial step 1 (David, Dec 9 2026): pick a scent, see the full price crossed
 * out and the price after the code, buy in one click. The page works it all
 * out on the server and hands over ready-made strings and checkout links.
 *
 * Without JavaScript it is a plain GET form: /key/apply/buy looks the code up
 * by the trial token and sends them to the same checkout link. With it, the
 * button goes straight to the chosen bottle's link and the prices follow the
 * dropdown.
 */
export function TrialBuy({ options, token, save, pickLabel, buyLabel, saveLabel }: { options: TrialBuyOption[]; token: string; save: string; pickLabel: string; buyLabel: string; saveLabel: string }) {
  const [i, setI] = useState(0);
  const o = options[i] ?? options[0];
  if (!o) return null;
  return (
    <form
      method="get"
      action="/key/apply/buy"
      className="t-buy"
      onSubmit={(e) => {
        e.preventDefault();
        window.location.assign(o.href);
      }}
    >
      <input type="hidden" name="t" value={token} />
      <label className="t-buy-pick">
        <span className="k-sr">{pickLabel}</span>
        <select className="t-select" name="v" value={o.variantId} onChange={(e) => setI(Math.max(0, options.findIndex((x) => x.variantId === e.target.value)))}>
          {options.map((x) => (
            <option key={x.variantId} value={x.variantId}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <span className="t-price" aria-live="polite">
        <s className="t-price-was">
          <span className="k-sr">Was </span>
          {o.full}
        </s>
        <b className="t-price-now">
          <span className="k-sr">Now </span>
          {o.now}
        </b>
        <span className="t-save">
          {saveLabel} {save}
        </span>
      </span>
      <button type="submit" className="k-pill k-gold k-pill-gold t-buy-btn">
        {buyLabel} — {o.now}
      </button>
    </form>
  );
}
