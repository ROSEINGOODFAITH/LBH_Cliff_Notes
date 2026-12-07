"use client";

import { useActionState } from "react";
import { addCreatorAction, type AddCreatorState } from "../prebuilt-actions";

const EMPTY: AddCreatorState = { errors: [], values: { name: "", email: "", tiktok: "", instagram: "", code: "", word: "", discount: "", linkRate: "", ultaRate: "", shopifyDiscountId: "", fromSimpleAffiliate: true, emailNow: true } };

const hint = { fontSize: 12, lineHeight: "17px", color: "#8f8576" } as const;
const check = { display: "flex", alignItems: "flex-start", gap: 10, minHeight: 44, fontSize: 14, lineHeight: "20px", color: "#f2e8d5", cursor: "pointer" } as const;
const box = { width: 20, height: 20, marginTop: 1, flexShrink: 0, accentColor: "#e6c780" } as const;

/**
 * The "Add a creator" form. It keeps what was typed when something needs
 * fixing (the answer comes back in place; nothing typed goes into a URL).
 */
export function AddCreatorForm({ codeHint, standard, cap, storefront }: { codeHint: string; standard: { link: string; ulta: string }; cap: string; storefront: string }) {
  const [state, action, pending] = useActionState<AddCreatorState | null, FormData>(addCreatorAction, EMPTY);
  const v = (state ?? EMPTY).values;
  const errors = (state ?? EMPTY).errors;
  // React clears an uncontrolled form after its action runs; the key puts back what was typed.
  const round = JSON.stringify(v) + errors.length;
  return (
    <form action={action} key={round} className="flex flex-col" style={{ gap: 18, maxWidth: 760 }}>
      {errors.length > 0 && (
        <div role="alert" className="a-warn flex flex-col" style={{ gap: 4, padding: "12px 16px", border: "1px solid #6b3a2e", borderRadius: 14, fontSize: 14, lineHeight: "20px" }}>
          {errors.map((e) => (
            <span key={e}>{e}</span>
          ))}
        </div>
      )}
      <div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <label className="a-label">
          Name
          <input className="a-input" name="name" defaultValue={v.name} autoComplete="off" placeholder="First and last name" />
        </label>
        <label className="a-label">
          Email (required)
          <input className="a-input" name="email" type="email" required defaultValue={v.email} autoComplete="off" autoCapitalize="none" placeholder="name@example.com" />
        </label>
        <label className="a-label">
          TikTok handle
          <input className="a-input" name="tiktok" defaultValue={v.tiktok} autoComplete="off" autoCapitalize="none" placeholder="@name or profile link" />
        </label>
        <label className="a-label">
          Instagram handle
          <input className="a-input" name="instagram" defaultValue={v.instagram} autoComplete="off" autoCapitalize="none" placeholder="@name or profile link" />
        </label>
      </div>
      <span style={hint}>One handle is enough. With none, they are asked for it when they sign up.</span>

      <div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <label className="a-label">
          Code they already use (optional)
          <input className="a-input k-mono" name="code" defaultValue={v.code} autoComplete="off" autoCapitalize="characters" placeholder="For example SUNNY10" aria-describedby="code-hint" />
        </label>
        <label className="a-label">
          Link word (optional)
          <input className="a-input k-mono" name="word" defaultValue={v.word} autoComplete="off" autoCapitalize="none" placeholder="Letters only" aria-describedby="word-hint" />
        </label>
      </div>
      <span id="code-hint" style={hint}>
        {codeHint}
      </span>
      <span id="word-hint" style={hint}>
        Their link is {storefront}/word. Leave it empty and it comes from the code, or from their handle.
      </span>

      <div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <label className="a-label">
          What their code gives customers (optional)
          <input className="a-input" name="discount" defaultValue={v.discount} autoComplete="off" placeholder="For example 10% off" aria-describedby="discount-hint" />
        </label>
        <label className="a-label">
          Shopify discount ID (optional)
          <input className="a-input k-mono" name="shopifyDiscountId" defaultValue={v.shopifyDiscountId} autoComplete="off" autoCapitalize="none" placeholder="gid://shopify/DiscountCodeNode/…" />
        </label>
      </div>
      <span id="discount-hint" style={hint}>
        For your reference. Typed as a percent (10% off), it is also what their own screens say their audience gets. The Key never changes the discount in Shopify.
      </span>

      <div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <label className="a-label">
          Their rate on link and code sales, % (optional)
          <input className="a-input" name="linkRate" inputMode="decimal" defaultValue={v.linkRate} autoComplete="off" placeholder={`Standard: ${standard.link}`} aria-describedby="rate-hint" />
        </label>
        <label className="a-label">
          Their rate on Ulta receipts, % (optional)
          <input className="a-input" name="ultaRate" inputMode="decimal" defaultValue={v.ultaRate} autoComplete="off" placeholder={`Standard: ${standard.ulta}`} aria-describedby="rate-hint" />
        </label>
      </div>
      <span id="rate-hint" style={hint}>
        Leave empty for the standard rate. Up to {cap}. Only they and you ever see their rate.
      </span>

      <div className="flex flex-col" style={{ gap: 4 }}>
        <label style={check}>
          <input type="checkbox" name="fromSimpleAffiliate" defaultChecked={v.fromSimpleAffiliate} style={box} />
          <span>
            They are in Simple Affiliate today
            <span style={{ ...hint, display: "block" }}>Keeps a reminder on their row until you confirm they were removed or paused there, so no sale is paid twice.</span>
          </span>
        </label>
        <label style={check}>
          <input type="checkbox" name="emailNow" defaultChecked={v.emailNow} style={box} />
          <span>
            Email them now
            <span style={{ ...hint, display: "block" }}>Off: nothing is sent. You get the link to send yourself.</span>
          </span>
        </label>
      </div>

      <button type="submit" className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto", alignSelf: "flex-start" }} disabled={pending}>
        {pending ? "Adding…" : "Add this creator"}
      </button>
    </form>
  );
}
