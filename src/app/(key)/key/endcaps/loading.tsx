import { KeyShell } from "@/components/key/key-ui";

/** Shown the instant the endcap page is tapped (from Home, Submit or a pass), so a tap never looks like it did nothing. */
export default function EndcapsLoading() {
  return (
    <KeyShell active="/key">
      <main aria-busy="true" className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <span className="k-sr">Loading</span>
        <div style={{ height: 44 }} />
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Film at <span className="k-it">Ulta.</span>
        </h1>
        <div style={{ height: 190, borderRadius: 22, background: "#0b0a09", opacity: 0.85 }} />
        <div style={{ height: 48, borderRadius: 14, background: "#ece6dc" }} />
        <div style={{ height: 48, borderRadius: 14, background: "#ece6dc" }} />
        <div style={{ height: 320, borderRadius: 22, background: "#ece6dc" }} />
      </main>
    </KeyShell>
  );
}
