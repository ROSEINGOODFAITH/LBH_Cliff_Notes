import type { ReactNode } from "react";
import { KEY_FONTS } from "@/components/key/key-ui";

export const metadata = {
  title: "The Key · Laurel Bath House",
  description: "The Laurel Bath House creator army.",
};

/** The Key route group: its own type + palette, scoped under .key-app. */
export default function KeyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="key-app min-h-screen">
      {/* React 19 hoists this stylesheet into <head>; scoped to The Key on purpose. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" precedence="default" href={KEY_FONTS} />
      {children}
    </div>
  );
}
