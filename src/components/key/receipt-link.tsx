import { CopyButton } from "./key-client";

export interface ReceiptLinkInfo {
  /** https://laurelbathhouse.com/r/jules */
  link: string;
  /** laurelbathhouse.com/r/jules */
  shown: string;
  /** The ready-to-post line. */
  postLine: string;
  /** Server-made QR code (inline SVG) for the link. */
  qr: string;
}

/**
 * The creator's Ulta receipt link, three ways: the link with Copy, a QR code
 * to screenshot for in-store videos, and a line ready to post. Used in the
 * Home sheet and on My Card. Light background.
 */
export function ReceiptLinkPanel({ info, qrId }: { info: ReceiptLinkInfo; qrId: string }) {
  return (
    <div className="flex flex-col" style={{ gap: 14 }}>
      <div className="flex items-center justify-between" style={{ gap: 10 }}>
        <span className="k-mono" style={{ minWidth: 0, fontSize: 14, lineHeight: "20px", color: "#1a1714", overflowWrap: "anywhere" }}>
          {info.shown}
        </span>
        <CopyButton text={info.link} label="Copy" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 18px", flexShrink: 0 }}>
          <span className="k-sr">Receipt link: </span>
        </CopyButton>
      </div>
      <div className="flex items-center" style={{ gap: 14, padding: 12, borderRadius: 16, background: "#fff" }}>
        <div id={qrId} className="k-qr" role="img" aria-label={`QR code for ${info.shown}`} style={{ width: 116, height: 116, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: info.qr }} />
        <span className="flex flex-col" style={{ gap: 4, minWidth: 0 }}>
          <b style={{ fontSize: 15, lineHeight: "20px", color: "#1a1714" }}>Screenshot this</b>
          <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>Show it in your in-store videos. Shoppers scan it, snap their receipt, get a free mini.</span>
        </span>
      </div>
      <div className="flex flex-col" style={{ gap: 8 }}>
        <span className="k-cap" style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "#4f4840", fontFamily: "'Geist Mono', ui-monospace, monospace" }}>
          Ready to post
        </span>
        <p style={{ margin: 0, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea", fontSize: 15, lineHeight: "21px", color: "#1a1714", overflowWrap: "anywhere" }}>{info.postLine}</p>
        <CopyButton text={info.postLine} label="Copy the line" className="k-pill k-pill-sm" style={{ height: 44, alignSelf: "flex-end" }} />
      </div>
    </div>
  );
}
