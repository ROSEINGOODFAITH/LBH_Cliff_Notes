import type { ReactNode } from "react";
import { KEY_FONTS } from "@/components/key/key-ui";

export const metadata = { title: "Back Room · The Key" };

/** The Key admin ("Back Room"): dark Command Center look, team allowlist enforced by middleware + each page. */
export default function KeyAdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="key-app key-admin">
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" precedence="default" href={KEY_FONTS} />
      {children}
    </div>
  );
}
