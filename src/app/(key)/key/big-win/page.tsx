import Link from "next/link";
import { BackLink, Cap, Chk, KeyHero, KeyShell, heroGradient } from "@/components/key/key-ui";
import { bigWinStatus } from "@/lib/key/bigwin";
import { requireKeyMember } from "@/lib/key/session";
import { armyLifetimeBottles, memberBottles, memberNoLabel } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

const POINTS = ["It's our combined efforts. Every bottle the army sells counts together.", "The more the army sells, the bigger the army's share.", "The more you sold, the bigger your cut."];

/** Part 2 · The Big Win. Display only: counts, no percentages, nothing here ever pays. */
export default async function BigWinPage() {
  const { member } = await requireKeyMember();
  const [army, mine, lounge] = await Promise.all([armyLifetimeBottles(), memberBottles(member.id), loungeUnread(member)]);
  const status = bigWinStatus(army);
  return (
    <KeyShell loungeNew={lounge.count} background={heroGradient(130)}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <Cap gold>Part 2</Cap>
        </div>
        <h1 className="k-ser text-center" style={{ fontSize: 48, lineHeight: "48px" }}>
          The Big <span className="k-it">Win.</span>
        </h1>
        <KeyHero width={260} no={memberNoLabel(member.memberNo)} engraved={member.vanity ? `/${member.vanity}` : null} id="bw" />

        <div className="flex flex-col" style={{ color: "#1a1714", gap: 16 }}>
          <p className="k-ser text-center" style={{ fontSize: 26, lineHeight: "30px" }}>
            If Laurel Bath House is ever sold, in whole or in part, <span className="k-it">the creator army gets a share of that sale.</span>
          </p>
          <ul style={{ margin: 0, padding: "2px 16px", listStyle: "none", background: "#ece6dc", borderRadius: 20 }}>
            {POINTS.map((p, i) => (
              <li key={p} className="flex items-start" style={{ gap: 12, padding: "12px 0", borderTop: i ? "1px solid #cfc6b8" : undefined }}>
                <Chk />
                <span style={{ fontSize: 15, lineHeight: "22px" }}>{p}</span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2" style={{ borderTop: "1px solid #1a1714", paddingTop: 12, gap: 10 }}>
            <div className="flex flex-col" style={{ gap: 3 }}>
              <span className="k-cap k-cap-b">The army has sold</span>
              <span style={{ fontSize: 13 }}>
                {army.toLocaleString("en-US")} bottles · {status.unlocked ? "unlocked" : `${status.bottlesToUnlock.toLocaleString("en-US")} to unlock`}
              </span>
            </div>
            <div className="flex flex-col" style={{ gap: 3 }}>
              <span className="k-cap k-cap-b">You have sold</span>
              <span style={{ fontSize: 13 }}>{mine.toLocaleString("en-US")} bottles, all time</span>
            </div>
          </div>
          <p className="k-cap text-center" style={{ color: "#4f4840", letterSpacing: ".1em", lineHeight: "16px" }}>
            Not stock. Pays in cash only if Laurel Bath House is sold. Terms apply.
          </p>
          <Link href="/key/details" className="k-u flex items-center justify-center" style={{ height: 44, marginTop: -8, fontSize: 14, fontWeight: 600 }}>
            See the details
          </Link>
        </div>
      </main>
    </KeyShell>
  );
}
