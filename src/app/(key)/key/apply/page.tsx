import { GoldKey, KeyShell, Notice } from "@/components/key/key-ui";
import { applyAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  email: "Add a real email so we can send your Key.",
  invite: "You need a Key to get in. Join the waitlist and we'll send one.",
  used: "That Key was already used. Join the waitlist for a new one.",
  expired: "That Key expired. Join the waitlist for a new one.",
  revoked: "That Key was taken back. Join the waitlist for a new one.",
  not_found: "That Key doesn't open anything. Join the waitlist.",
};

export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ done?: string; err?: string }> }) {
  const sp = await searchParams;
  return (
    <KeyShell nav={false}>
      <main className="flex min-h-screen flex-col gap-6 px-6 pb-10 pt-8">
        <span className="k-cap k-mute">Laurel Bath House · The Key</span>
        <GoldKey width={160} id="ap" />
        <h1 className="k-ser text-[44px] leading-[46px] italic">The army is invite-only.</h1>
        <p className="text-[15px] leading-6">No Key yet? Get on the list. We open spots every week, and members can pass you one.</p>
        {sp.err && <Notice>{ERR[sp.err] ?? "Something went wrong — try again."}</Notice>}
        {sp.done ? (
          <Notice>You&apos;re on the list. Watch your inbox for a Key.</Notice>
        ) : (
          <form action={applyAction} className="flex flex-col gap-3">
            <input className="k-input" name="name" placeholder="Your name" autoComplete="name" />
            <input className="k-input" name="email" type="email" required placeholder="Email" autoComplete="email" />
            <input className="k-input" name="tiktok" placeholder="TikTok @handle" />
            <input className="k-input" name="instagram" placeholder="Instagram @handle" />
            <textarea className="k-input" style={{ height: 96, paddingTop: 12 }} name="why" placeholder="Why LBH? (optional)" />
            <button className="k-pill mt-2" type="submit">
              Join the waitlist
            </button>
          </form>
        )}
      </main>
    </KeyShell>
  );
}
