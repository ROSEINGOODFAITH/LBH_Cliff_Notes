import { notFound } from "next/navigation";
import { Cap, GoldKey, KeyShell, Notice } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { getMemberByVanity } from "@/lib/key/service";
import { submitReceiptAction } from "./actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  creator: "We couldn't find that creator.",
  photo: "Add a clear photo of your Ulta receipt (image, under 8 MB).",
  email: "Add your email so we can confirm your mini.",
  mini: "Pick your free mini.",
  address: "We need a full ship-to address for your mini.",
};
const DONE: Record<string, string> = {
  approved: "Got it — your receipt checks out. Your mini is on its way.",
  pending: "Got it. We'll check your receipt and email you when your mini ships.",
  duplicate: "This receipt was already used, so it can't count twice.",
};

export default async function ReceiptDropPage({ params, searchParams }: { params: Promise<{ word: string }>; searchParams: Promise<{ err?: string; done?: string }> }) {
  const { word } = await params;
  const sp = await searchParams;
  const member = await getMemberByVanity(word);
  if (!member || member.status !== "active") notFound();
  const who = member.tiktokHandle ?? member.igHandle ?? member.vanity;

  return (
    <KeyShell nav={false}>
      <main className="flex min-h-screen flex-col gap-5 px-6 pb-10 pt-8">
        <Cap className="k-mute">Laurel Bath House · Receipt Drop</Cap>
        <GoldKey width={140} id="rd" />
        <h1 className="k-ser text-[44px] leading-[46px] italic">Bought it at Ulta? Get a free mini.</h1>
        <p className="text-[15px]">Upload your receipt and @{who} gets the credit.</p>
        {sp.err && <Notice>{ERR[sp.err] ?? "Something went wrong — try again."}</Notice>}
        {sp.done ? (
          <Notice>{DONE[sp.done] ?? DONE.pending}</Notice>
        ) : (
          <form action={submitReceiptAction} className="flex flex-col gap-3">
            <input type="hidden" name="word" value={member.vanity ?? word} />
            <label className="k-card flex cursor-pointer flex-col gap-2">
              <Cap className="font-semibold">Receipt photo</Cap>
              <input type="file" name="photo" accept="image/*" capture="environment" required />
            </label>
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="k-cap mb-2 font-semibold">Pick your mini</legend>
              {KEY_CONFIG.receipts.minis.map((m) => (
                <label key={m} className="k-card flex cursor-pointer items-center gap-2 has-[:checked]:outline has-[:checked]:outline-2 has-[:checked]:outline-[#8a6420]">
                  <input type="radio" name="mini" value={m} required />
                  <span className="k-ser text-[18px] italic">{m}</span>
                </label>
              ))}
            </fieldset>
            <details className="k-card">
              <summary className="cursor-pointer text-[14px] font-medium">Photo blurry? Type the receipt details</summary>
              <div className="mt-3 flex flex-col gap-2">
                <input className="k-input" name="receiptNumber" placeholder="Receipt / transaction #" />
                <input className="k-input" name="storeNumber" placeholder="Store #" />
                <input className="k-input" name="purchaseDate" type="date" />
                <div className="grid grid-cols-2 gap-2">
                  <input className="k-input" name="total" placeholder="LBH total $" inputMode="decimal" />
                  <input className="k-input" name="bottles" placeholder="LBH bottles" inputMode="numeric" defaultValue="1" />
                </div>
              </div>
            </details>
            <Cap className="mt-2 font-semibold">Ship my mini to</Cap>
            <input className="k-input" name="email" type="email" required placeholder="Email" autoComplete="email" />
            <input className="k-input" name="shipName" placeholder="Full name" autoComplete="name" />
            <input className="k-input" name="address1" placeholder="Street address" required autoComplete="address-line1" />
            <input className="k-input" name="address2" placeholder="Apt, suite (optional)" autoComplete="address-line2" />
            <div className="grid grid-cols-2 gap-2">
              <input className="k-input" name="city" placeholder="City" required autoComplete="address-level2" />
              <input className="k-input" name="province" placeholder="State" autoComplete="address-level1" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className="k-input" name="zip" placeholder="ZIP" required autoComplete="postal-code" />
              <input className="k-input" name="country" placeholder="Country" defaultValue="US" autoComplete="country" />
            </div>
            <button className="k-pill mt-3" type="submit">
              Send my receipt
            </button>
            <p className="text-center text-[12px] k-mute">One mini per receipt. Receipts are checked before minis ship.</p>
          </form>
        )}
      </main>
    </KeyShell>
  );
}
