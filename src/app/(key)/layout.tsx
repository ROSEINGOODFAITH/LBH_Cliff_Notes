import type { ReactNode } from "react";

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
      <link
        rel="stylesheet"
        precedence="default"
        href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap"
      />
      {children}
    </div>
  );
}
