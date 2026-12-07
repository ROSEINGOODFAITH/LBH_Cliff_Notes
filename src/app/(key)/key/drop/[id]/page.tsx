import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink, Cap, InfoDot, KeyShell, heroGradient } from "@/components/key/key-ui";
import { scentImage } from "@/lib/key/config";
import { shortDate } from "@/lib/key/bonus";
import { requireKeyMember } from "@/lib/key/session";
import { getDrop } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** A Drop: the brief, three hooks, when it closes, and "I'm in" → Submit. */
export default async function DropPage({ params }: { params: Promise<{ id: string }> }) {
  const { member } = await requireKeyMember();
  const { id } = await params;
  const [drop, lounge] = await Promise.all([getDrop(id), loungeUnread(member)]);
  if (!drop) notFound();
  const img = scentImage(drop.product);
  const words = drop.name.trim().split(/\s+/);
  const hooks = ((drop.hooks ?? []) as string[]).filter(Boolean);
  const open = drop.status === "open" && (!drop.closesAt || drop.closesAt.getTime() > Date.now());
  return (
    <KeyShell loungeNew={lounge.count} background={heroGradient(159, [232, 305, 366, 415, 451])}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key/lounge" label="Back to The Lounge" light />
          <Cap style={{ color: "#b3a998" }}>Members only</Cap>
        </div>
        <div className="flex flex-col text-center" style={{ gap: 6 }}>
          <Cap gold style={{ fontSize: 11 }}>
            Drop No. {String(drop.number ?? 1).padStart(2, "0")}
            {drop.ultaOnly ? " · Ulta push" : ""}
          </Cap>
          <h1 className="k-ser" style={{ fontSize: 56, lineHeight: "54px" }}>
            {words.length > 1 ? (
              <>
                {words.slice(0, -1).join(" ")} <span className="k-it">{words[words.length - 1]}</span>
              </>
            ) : (
              <span className="k-it">{drop.name}</span>
            )}
          </h1>
        </div>
        <div className="flex justify-center" style={{ padding: "0 0 4px", minHeight: 190 }}>
          {img ? (
            <Image src={img} alt={`${drop.product} bottle`} width={160} height={240} priority style={{ height: 190, width: "auto", filter: "drop-shadow(0 0 30px rgba(255,212,130,.55)) drop-shadow(0 14px 18px rgba(0,0,0,.3))" }} />
          ) : (
            <div className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ width: 120, height: 120, borderRadius: 9999, fontSize: 44, alignSelf: "center", boxShadow: "0 0 28px rgba(255,212,130,.55)" }}>
              {String(drop.number ?? 1).padStart(2, "0")}
            </div>
          )}
        </div>
        <div className="flex flex-col" style={{ color: "#1a1714", gap: 16 }}>
          {drop.brief && (
            <p className="text-center" style={{ fontSize: 15, lineHeight: "22px", color: "#3a342d", whiteSpace: "pre-line" }}>
              {drop.brief}
            </p>
          )}
          <div className="grid grid-cols-2" style={{ borderTop: "1px solid #1a1714", paddingTop: 12, gap: 10 }}>
            <div className="flex flex-col" style={{ gap: 3 }}>
              <span className="k-cap k-cap-b">Closes</span>
              <span style={{ fontSize: 13 }}>{drop.closesAt ? shortDate(drop.closesAt) : "Open"}</span>
            </div>
            <div className="flex flex-col" style={{ gap: 3 }}>
              <span className="k-cap k-cap-b">Where</span>
              <span style={{ fontSize: 13 }}>{drop.ultaOnly ? "Ulta" : "Ulta + online"}</span>
            </div>
          </div>
          {hooks.length > 0 && (
            <section aria-label="Hooks" style={{ background: "#ece6dc", borderRadius: 20, padding: "6px 16px" }}>
              {hooks.map((h, i) => (
                <div key={i} className="flex" style={{ gap: 12, padding: "12px 0", borderTop: i ? "1px solid #cfc6b8" : undefined }}>
                  <span className="k-ser k-it" style={{ fontSize: 22, lineHeight: "22px", color: "#8a6420" }}>
                    {i + 1}
                  </span>
                  <span style={{ fontSize: 14, lineHeight: "20px" }}>{h}</span>
                </div>
              ))}
            </section>
          )}
        </div>
        <div className="flex flex-col" style={{ marginTop: "auto", gap: 8 }}>
          {open ? (
            <Link href="/key/submit" className="k-pill">
              I&apos;m in
            </Link>
          ) : (
            <div className="k-pill" style={{ opacity: 0.5 }} aria-disabled="true">
              This Drop is closed
            </div>
          )}
          <div className="flex items-center justify-center" style={{ gap: 6, fontSize: 12, color: "#4f4840" }}>
            <InfoDot /> Show your Key QR for 2 seconds · tag it #ad · terms apply
          </div>
        </div>
      </main>
    </KeyShell>
  );
}
