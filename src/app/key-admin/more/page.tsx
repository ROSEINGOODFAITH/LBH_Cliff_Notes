import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { giftBoxCount } from "@/lib/key/service";
import { loungeStats } from "@/lib/key/lounge-service";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

function Row({ href, title, sub, n }: { href: string; title: string; sub: string; n?: number }) {
  return (
    <Link href={href} className="b-row">
      <span style={{ minWidth: 0 }}>
        <span className="b-todo-t" style={{ fontSize: 17 }}>{title}</span>
        <span className="b-todo-s">{sub}</span>
      </span>
      {n ? <span className="b-subcount" style={{ marginLeft: "auto" }}>{n}</span> : null}
      <svg className="b-chev" style={n ? { marginLeft: 0 } : undefined} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9 5 7 7-7 7" />
      </svg>
    </Link>
  );
}

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="flex flex-col" style={{ gap: 10 }}>
    <h2 className="b-h">{label}</h2>
    <div className="b-menu">{children}</div>
  </section>
);

/** More: everything that is not a daily job. Each row is one of the existing Back Room pages. */
export default async function MorePage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [lounge, boxes] = await Promise.all([loungeStats(new Date()).catch(() => ({ flagged: 0 })), giftBoxCount().catch(() => 0)]);
  return (
    <KeyAdminShell active="/key-admin/more" eyebrow="More" msg={sp.msg} title={<>More.</>}>
      <Group label="Now and then">
        <Row href="/key-admin/numbers" title="Numbers & the pot" sub="Bottles sold, the quarterly pot, the Big Win" />
        <Row href="/key-admin/lounge" title="The Lounge" sub="Post to your creators, check reports" n={lounge.flagged} />
        <Row href="/key-admin/gift-boxes" title="Ship list" sub="Scents and VIP boxes to send" n={boxes} />
        <Row href="/key-admin/add-creator" title="Add a creator" sub="Bring in someone who already sells for you" />
      </Group>
      <Group label="Set up">
        <Row href="/key-admin/drops" title="Drop Builder" sub="Set up a new launch" />
        <Row href="/key-admin/shopify" title="Shopify" sub="Check the store connection" />
        <Row href="/key-admin/setup" title="Setup" sub="What's switched on" />
      </Group>
      <Group label="Leave">
        <Row href="/creators" title="Cliff Notes" sub="Back to the creator list" />
      </Group>
    </KeyAdminShell>
  );
}
