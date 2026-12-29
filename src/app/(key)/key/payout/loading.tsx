import { KeyShell } from "@/components/key/key-ui";

/** Shown the instant the payout page is opened, so a tap on the email button never looks like it did nothing. */
export default function PayoutLoading() {
  return (
    <KeyShell active="/key">
      <main aria-busy="true" className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <span className="k-sr">Loading</span>
        <div style={{ height: 44 }} />
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          How should we <span className="k-it">pay you?</span>
        </h1>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ height: 84, borderRadius: 20, background: "#ece6dc" }} />
        ))}
      </main>
    </KeyShell>
  );
}
