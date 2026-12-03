// PR-136 Part B: the founder's dashboard. Every value comes from Vercel's encrypted environment (set by the founder);
// nothing personal or secret lives in the repository.

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`dashboard not configured: ${name} missing`);
  return v;
}

export const dashConfig = () => ({
  baseUrl: need("DASH_BASE_URL"), // e.g. https://www.vyuhas.com (no trailing slash)
  googleClientId: need("DASH_GOOGLE_CLIENT_ID"),
  googleClientSecret: need("DASH_GOOGLE_CLIENT_SECRET"),
  allowedEmail: need("DASH_ALLOWED_EMAIL").trim().toLowerCase(), // the founder's one Google account
  sessionSecret: need("DASH_SESSION_SECRET"), // >= 32 random bytes, base64
  bucket: need("DASH_SNAPSHOT_BUCKET"),
  object: process.env.DASH_SNAPSHOT_OBJECT || "snapshot.json",
  readerKeyB64: need("DASH_GCS_READER_KEY_B64"), // service-account JSON (read-only on the bucket), base64
});

export const SESSION_COOKIE = "__Host-qd_session";
export const LOGIN_COOKIE = "__Host-qd_login";
export const IDLE_SECONDS = 30 * 60;
export const ABSOLUTE_SECONDS = 8 * 60 * 60;
export const STALE_SECONDS = 30 * 60;
