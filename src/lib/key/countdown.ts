/** Days / hours / minutes left until `endsAtMs` (minutes rounded up, so it never shows 0m early). Pure; tested in tests/key-endcap.test.ts. */
export function timeLeft(endsAtMs: number, nowMs: number): { d: number; h: number; m: number; over: boolean } {
  const left = Math.max(0, endsAtMs - nowMs);
  const mins = Math.ceil(left / 60_000);
  return { d: Math.floor(mins / 1440), h: Math.floor((mins % 1440) / 60), m: mins % 60, over: left <= 0 };
}
