import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { AppNav } from "@/components/app-nav";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/key-admin", label: "Army & pools" },
  { href: "/key-admin/posts", label: "Post queue" },
  { href: "/key-admin/receipts", label: "Receipts" },
  { href: "/key-admin/payouts", label: "Payouts" },
  { href: "/key-admin/drops", label: "Drops" },
  { href: "/key-admin/waitlist", label: "Waitlist" },
];

/** Admin chrome for The Key, inside the existing CRM nav (team allowlist enforced). */
export async function KeyAdminShell({ active, children, msg }: { active: string; children: ReactNode; msg?: string | null }) {
  const team = await requireTeamMember();
  return (
    <div className="min-h-screen">
      <AppNav active="/key-admin" email={team.email} />
      <main className="container space-y-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-sm font-semibold">The Key · creator army</h1>
            <p className="text-xs text-muted-foreground">All program numbers are placeholders in src/lib/key/config.ts. Nothing pays without your approval.</p>
          </div>
          <nav className="flex flex-wrap gap-1">
            {TABS.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className={cn("rounded-full px-3 py-1.5 text-xs", active === t.href ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>
        {msg && <div className="rounded-md border border-border bg-secondary/40 px-4 py-2 text-xs">{msg}</div>}
        {children}
      </main>
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bento rounded-panel bg-card p-4">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="tnum mt-1 text-2xl font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
