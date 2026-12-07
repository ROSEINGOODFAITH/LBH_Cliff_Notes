/**
 * Every Key integration is an adapter with a REAL implementation (used only
 * when its env vars are set) and a MOCK (the default, and always in tests).
 * KEY_MOCK=1 forces every adapter into mock mode. Mocks never touch the network.
 */
export function keyMockMode(): boolean {
  return process.env.KEY_MOCK === "1" || process.env.NODE_ENV === "test";
}

export function envSet(...names: string[]): boolean {
  return names.every((n) => Boolean(process.env[n]?.trim()));
}

/** Fetch with a timeout; adapters never hang a server action. */
export async function timedFetch(url: string, init: RequestInit = {}, ms = 15_000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}
