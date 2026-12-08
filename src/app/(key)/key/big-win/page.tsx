import "../home.css";
import Link from "next/link";
import { BackLink, BigWinStamp, Cap, KeyHero, KeyShell, heroGradient } from "@/components/key/key-ui";
import { IconBottle, IconChevron, IconLock, IconPeople, IconRise, IconSlice, IconUnlock, KeyIconDefs, LockGauge } from "@/components/key/key-icons";
import { bigWinStatus } from "@/lib/key/bigwin";
import { KEY_CONFIG } from "@/lib/key/config";
import { requireKeyMember } from "@/lib/key/session";
import { armyLifetimeBottles, memberBottles, memberNoLabel } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** Three icon lines (a few words each); the full sentence for each sits behind "How it works". */
const LINES = [
  { Icon: IconPeople, short: "Every bottle counts, together.", full: "It's our combined efforts. Every bottle the army sells counts together." },
  { Icon: IconRise, short: "The army sells more, its share grows.", full: "The more the army sells, the bigger the army's share." },
  { Icon: IconSlice, short: "You sell more, your cut grows.", full: "The more you sold, the bigger your cut." },
];

/** Part 2 · The Big Win. Display only: counts, no percentages, no dollar examples, nothing here ever pays. Stamped "not available yet" (KEY_CONFIG.bigWin.stamp). */
export default async function BigWinPage() {
  const { member } = await requireKeyMember();
  const [army, mine, lounge] = await Promise.all([armyLifetimeBottles(), memberBottles(member.id), loungeUnread(member)]);
  const status = bigWinStatus(army);
  const num = (v: number) => v.toLocaleString("en-US");
  const goal = status.unlockBottles;
  return (
    <KeyShell loungeNew={lounge.count} background={heroGradient(130)}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 22px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <Cap gold>Part 2</Cap>
        </div>
        <h1 className="k-ser text-center" style={{ fontSize: 48, lineHeight: "48px" }}>
          The Big <span className="k-it">Win.</span>
        </h1>
        {/* Not live yet: the stamp sits across the key, so it is the first thing anyone sees here. */}
        <div id="bw-stamp" className="relative flex justify-center" style={{ marginTop: -6 }}>
          <div style={{ opacity: KEY_CONFIG.bigWin.stamp ? 0.5 : 1, filter: KEY_CONFIG.bigWin.stamp ? "saturate(.4)" : undefined }}>
            <KeyHero width={260} no={memberNoLabel(member.memberNo)} engraved={member.vanity ? `/${member.vanity}` : null} id="bw" />
          </div>
          <span className="absolute flex items-center justify-center" style={{ inset: 0, paddingBottom: 30 }}>
            <BigWinStamp size="lg" />
          </span>
        </div>

        <div className="flex flex-col" style={{ color: "#1a1714", gap: 14 }}>
          <p className="k-ser text-center" style={{ fontSize: 26, lineHeight: "30px" }}>
            If Laurel Bath House is ever sold, in whole or in part, <span className="k-it">the creator army gets a share of that sale.</span>
          </p>

          <section aria-label="Unlock progress" style={{ padding: "14px 16px", background: "#ece6dc", borderRadius: 20 }}>
            <div className="flex items-center" style={{ gap: 10 }}>
              <LockGauge progress={status.progress} label={status.unlocked ? "Unlocked" : "Locked"} size={34} id="bw-lock" />
              <div
                role="progressbar"
                aria-label="Army bottles toward the unlock"
                aria-valuemin={0}
                aria-valuemax={goal}
                aria-valuenow={Math.min(army, goal)}
                aria-valuetext={`${num(army)} of ${num(goal)} bottles`}
                className="k-bar"
                style={{ flex: 1, height: 10 }}
              >
                <div className="k-gold k-fill" style={{ width: `${status.progress * 100}%`, height: "100%", borderRadius: 9999 }} />
              </div>
              <IconUnlock label={`Unlocks at ${num(goal)} bottles`} size={22} tone="deep" style={{ opacity: status.unlocked ? 1 : 0.55 }} />
            </div>
            <div className="flex flex-wrap items-center justify-between" style={{ gap: "4px 12px", marginTop: 10, fontSize: 14 }}>
              <span>
                {status.unlocked ? (
                  <>
                    <b>Unlocked</b> · {num(army)} army bottles
                  </>
                ) : (
                  <>
                    <b>{num(army)}</b> of {num(goal)} army bottles
                  </>
                )}
              </span>
              <span className="flex items-center" style={{ gap: 5, color: "#4f4840" }}>
                <IconBottle label="Your bottles, all time" size={16} tone="deep" />
                <span>
                  <b style={{ color: "#1a1714" }}>{num(mine)}</b> yours
                </span>
              </span>
            </div>
          </section>

          <ul style={{ margin: 0, padding: "2px 16px", listStyle: "none", background: "#ece6dc", borderRadius: 20 }}>
            {LINES.map(({ Icon, short }, i) => (
              <li key={short} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: i ? "1px solid #cfc6b8" : undefined }}>
                <span className="h-orb" style={{ width: 38, height: 38, boxShadow: "none" }}>
                  <Icon label={short} quiet size={20} />
                </span>
                <span style={{ fontSize: 15, lineHeight: "21px" }}>{short}</span>
              </li>
            ))}
          </ul>

          <p className="k-cap text-center" style={{ color: "#4f4840", letterSpacing: ".1em", lineHeight: "16px" }}>
            Not stock. Pays in cash only if Laurel Bath House is sold. Terms apply.
          </p>

          <details id="bw-more" className="h-d h-light" style={{ marginTop: -4 }}>
            <summary className="flex items-center justify-center" style={{ display: "flex", gap: 6, minHeight: 44, fontSize: 14, fontWeight: 600, color: "#8a6420" }}>
              How it works
              <IconChevron label="More" quiet size={16} tone="current" className="h-chev" />
            </summary>
            <ul style={{ margin: "2px 0 0", padding: "2px 16px", listStyle: "none", background: "#ece6dc", borderRadius: 20 }}>
              <li className="flex items-start" style={{ gap: 12, padding: "12px 0" }}>
                {status.unlocked ? <IconUnlock label="Unlocked" quiet size={20} tone="deep" style={{ marginTop: 1 }} /> : <IconLock label="Locked" quiet size={20} tone="deep" style={{ marginTop: 1 }} />}
                <span style={{ fontSize: 14, lineHeight: "21px" }}>
                  {status.unlocked ? `Unlocked: the army has sold ${num(goal)} bottles together.` : `Unlocks once the army has sold ${num(goal)} bottles together. ${num(status.bottlesToUnlock)} to go.`}
                </span>
              </li>
              {LINES.map(({ Icon, full }) => (
                <li key={full} className="flex items-start" style={{ gap: 12, padding: "12px 0", borderTop: "1px solid #cfc6b8" }}>
                  <Icon label={full} quiet size={20} tone="deep" style={{ marginTop: 1 }} />
                  <span style={{ fontSize: 14, lineHeight: "21px" }}>{full}</span>
                </li>
              ))}
            </ul>
          </details>
          <Link href="/key/details" className="k-u flex items-center justify-center" style={{ height: 44, marginTop: -10, fontSize: 14, fontWeight: 600 }}>
            See the details
          </Link>
        </div>
      </main>
    </KeyShell>
  );
}
