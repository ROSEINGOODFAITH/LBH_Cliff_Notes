import QRCode from "qrcode";

/** Server-side QR code as an inline SVG string. No external API. */
export async function qrSvg(text: string, opts: { dark?: string; light?: string; margin?: number } = {}): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: opts.margin ?? 1,
    color: { dark: opts.dark ?? "#1a1714", light: opts.light ?? "#00000000" },
  });
}
