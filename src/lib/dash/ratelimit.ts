// Sign-in attempts: at most 5 per 15 min per client IP (best effort: per server instance; Google's own protections
// sit in front of the password itself). Failures are logged without any address.
const WINDOW_MS = 15 * 60 * 1000, MAX = 5;
const hits = new Map<string, number[]>();

export function allow(ip: string, now = Date.now()): boolean {
  const xs = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (xs.length >= MAX) {
    hits.set(ip, xs);
    return false;
  }
  xs.push(now);
  hits.set(ip, xs);
  return true;
}
