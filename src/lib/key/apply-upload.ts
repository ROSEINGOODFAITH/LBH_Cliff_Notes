/**
 * The apply form's screenshots, shrunk in the browser before sending (Dec 9 2026).
 * Pure, no imports: the browser loads this file (see apply/apply-form-client.tsx).
 * Tested in tests/key-filter.test.ts.
 */

/** A picture's size after fitting its long edge inside `max` px (never enlarged). */
export function fitWithin(width: number, height: number, max: number = 1600): { width: number; height: number } {
  const long = Math.max(width, height);
  if (!(long > max)) return { width: Math.round(width), height: Math.round(height) };
  const k = max / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Would these files take the form past the cap? (Vercel refuses a request over ~4.5MB with a raw 413.) */
export function uploadTooBig(sizes: readonly number[], cap: number): boolean {
  return sizes.reduce((a, b) => a + Math.max(0, b), 0) > cap;
}
