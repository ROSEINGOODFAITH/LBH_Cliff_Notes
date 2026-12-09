import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { IconBanknote, IconBottle, IconCheck, IconKey } from "./key-icons";
import { headlineParts, type InviteBonusCopy } from "@/lib/key/invite-bonus";

/**
 * The invite offer, in the same words everywhere (KEY_CONFIG.inviteBonus.copy).
 *  - InviteOfferSteps: Share Key. Three icon steps, then the payoff, then the terms line.
 *  - InviteOfferCard: onboarding's last step. The headline, the one line, the terms.
 * Show them only while the offer is on (inviteOfferLive).
 */

const STEP_ICONS = [IconKey, IconCheck, IconBottle];

/** The terms line, with "Terms apply" linking to the rules on The details. */
export function InviteTerms({ terms, light }: { terms: string; light?: boolean }) {
  const at = terms.indexOf("Terms apply");
  const style = { fontSize: 12, lineHeight: "17px", color: light ? "#b3a998" : "#4f4840" };
  if (at < 0) return <p style={style}>{terms}</p>;
  const end = at + "Terms apply".length + (terms[at + "Terms apply".length] === "." ? 1 : 0);
  return (
    <p style={style}>
      {terms.slice(0, at)}
      <Link href="/key/details#invite-bonus" className="k-u" style={{ color: light ? "#e6c780" : "#8a6420" }}>
        {terms.slice(at, end)}
      </Link>
      {terms.slice(end)}
    </p>
  );
}

/** "Invite a creator." + gold "Get $50." */
export function InviteHeadline({ headline, className, style, as = "h2", id }: { headline: string; className?: string; style?: CSSProperties; as?: "h1" | "h2"; id?: string }) {
  const [lead, gold] = headlineParts(headline);
  const Tag = as;
  return (
    <Tag id={id} className={`k-ser ${className ?? ""}`} style={style}>
      {lead}
      {gold && (
        <>
          {" "}
          <span className="k-goldt" style={{ display: "inline-block" }}>
            {gold}
          </span>
        </>
      )}
    </Tag>
  );
}

export function InviteOfferSteps({ copy }: { copy: InviteBonusCopy }) {
  const arrow: ReactNode = (
    <span aria-hidden="true" style={{ alignSelf: "flex-start", marginTop: 19, color: "#8a6420", fontSize: 14, lineHeight: "14px" }}>
      →
    </span>
  );
  return (
    <section id="invite-offer" aria-label="How the invite bonus works" className="flex flex-col" style={{ gap: 14, padding: "16px 14px 14px", borderRadius: 20, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1.5px #c39a4c, 0 0 22px rgba(255,212,130,.3)" }}>
      <ol className="flex" style={{ margin: 0, padding: 0, listStyle: "none", gap: 4, alignItems: "stretch" }}>
        {copy.steps.slice(0, 3).map((step, i) => {
          const Icon = STEP_ICONS[i] ?? IconCheck;
          return (
            <Fragment key={step}>
              {i > 0 && arrow}
              <li className="flex flex-col items-center text-center" style={{ flex: "1 1 0", minWidth: 0, gap: 7 }}>
                <span className="flex items-center justify-center" style={{ position: "relative", width: 52, height: 52, borderRadius: 9999, background: "#141210", border: "1px solid #c39a4c", boxShadow: "0 0 14px rgba(255,212,130,.18)" }}>
                  <Icon label={step} quiet size={24} />
                  <span aria-hidden="true" className="k-mono" style={{ position: "absolute", top: -4, left: -4, width: 20, height: 20, borderRadius: 9999, background: "#0b0a09", border: "1px solid #6b5526", color: "#e6c780", fontSize: 10, lineHeight: "18px", textAlign: "center" }}>
                    {i + 1}
                  </span>
                </span>
                <span style={{ fontSize: 13, lineHeight: "17px", fontWeight: 600, overflowWrap: "anywhere" }}>{step}</span>
              </li>
            </Fragment>
          );
        })}
      </ol>
      <div className="k-gold flex items-center justify-center" style={{ gap: 10, minHeight: 52, padding: "8px 16px", borderRadius: 9999, boxShadow: "0 0 18px rgba(255,212,130,.45)" }}>
        <IconBanknote label="Cash" quiet size={24} tone="current" />
        <b className="k-ser" style={{ fontSize: 26, lineHeight: "28px", fontWeight: 400 }}>
          {copy.payoff}
        </b>
      </div>
      <InviteTerms terms={copy.terms} light />
    </section>
  );
}

export function InviteOfferCard({ copy }: { copy: InviteBonusCopy }) {
  return (
    <section id="invite-offer" aria-labelledby="invite-offer-title" className="flex items-center" style={{ gap: 14, padding: "14px 14px 14px 16px", borderRadius: 20, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1.5px #c39a4c, 0 0 22px rgba(255,212,130,.3)" }}>
      <span aria-hidden="true" className="k-gold flex items-center justify-center k-ser" style={{ flexShrink: 0, width: 62, height: 62, borderRadius: 9999, fontSize: 24, lineHeight: 1, boxShadow: "0 0 16px rgba(255,212,130,.5)" }}>
        {copy.amount}
      </span>
      <span className="flex flex-1 flex-col" style={{ gap: 4, minWidth: 0 }}>
        <InviteHeadline id="invite-offer-title" headline={copy.headline} style={{ fontSize: 24, lineHeight: "26px", color: "#f2e8d5" }} />
        <span style={{ fontSize: 13, lineHeight: "18px", color: "#cfc5b4" }}>{copy.sub}</span>
        <InviteTerms terms={copy.terms} light />
      </span>
    </section>
  );
}
