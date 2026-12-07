import { Cap, GoldKey, KeyShell, Notice } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/pools";
import { requireKeyMember } from "@/lib/key/session";
import { codeFor, displayLink } from "@/lib/key/vanity";
import { saveCardAction } from "../actions";

export const dynamic = "force-dynamic";

const METHOD_LABEL = { paypal: "PayPal", venmo: "Venmo", store_credit: "Store credit" } as const;

export default async function MyCardPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { member, user } = await requireKeyMember();
  const sp = await searchParams;
  const v = (member.verified ?? {}) as Record<string, boolean>;
  const chips = [
    { k: "tiktok", label: "TikTok", on: Boolean(v.tiktok) },
    { k: "instagram", label: "Instagram", on: Boolean(v.instagram) },
    { k: "email", label: "Email", on: Boolean(v.email || user.email) },
  ];

  return (
    <KeyShell active="/key/card">
      <section className="k-top flex flex-col items-center gap-3 px-6 pb-6 pt-6">
        <GoldKey width={240} no={member.memberNo} id="mc" />
        <span className="text-[16px] font-semibold">{member.vanity ? displayLink(member.vanity) : "—"}</span>
        <Cap className="text-[#e6c780]">Code {member.vanity ? codeFor(member.vanity) : "—"}</Cap>
        <div className="flex flex-wrap justify-center gap-2">
          {chips.map((c) => (
            <span key={c.k} className={c.on ? "k-chip" : "k-chip k-chip-off"} style={c.on ? undefined : { color: "#b3a998", borderColor: "#3a342e" }}>
              {c.on ? "✓" : "·"} {c.label} {c.on ? "verified" : "unverified"}
            </span>
          ))}
        </div>
      </section>
      <main className="flex flex-col gap-4 px-6 pb-8 pt-5">
        <h1 className="k-ser text-[40px] leading-[42px] italic">My Card</h1>
        {sp.saved && <Notice>Saved.</Notice>}
        <form action={saveCardAction} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <Cap>Name</Cap>
            <input className="k-input" name="name" defaultValue={member.name ?? ""} />
          </label>
          <label className="flex flex-col gap-1.5">
            <Cap>TikTok</Cap>
            <input className="k-input" name="tiktok" defaultValue={member.tiktokHandle ?? ""} placeholder="@handle" />
          </label>
          <label className="flex flex-col gap-1.5">
            <Cap>Instagram</Cap>
            <input className="k-input" name="instagram" defaultValue={member.igHandle ?? ""} placeholder="@handle" />
          </label>
          <fieldset className="mt-2 flex flex-col gap-2">
            <legend className="k-cap mb-2 font-semibold">How you get paid</legend>
            {KEY_CONFIG.payouts.methods.map((m) => (
              <label key={m} className="k-card flex cursor-pointer items-center gap-3 has-[:checked]:outline has-[:checked]:outline-2 has-[:checked]:outline-[#8a6420]">
                <input type="radio" name="payoutMethod" value={m} defaultChecked={member.payoutMethod === m} />
                <span className="flex-1 text-[15px] font-medium">{METHOD_LABEL[m]}</span>
                {m === "store_credit" && <span className="k-chip">+{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)} bonus</span>}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1.5">
            <Cap>PayPal email or Venmo @ (not needed for store credit)</Cap>
            <input className="k-input" name="payoutHandle" defaultValue={member.payoutHandle ?? ""} />
          </label>
          <button className="k-pill mt-3" type="submit">
            Save my card
          </button>
        </form>
      </main>
    </KeyShell>
  );
}
