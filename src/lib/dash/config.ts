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
  // The snapshot: a private Backblaze B2 bucket (S3 API), read with a READ-ONLY key limited to ops/dashboard/.
  b2Endpoint: need("DASH_B2_ENDPOINT"), // e.g. https://s3.<region>.backblazeb2.com
  b2Region: need("DASH_B2_REGION"), // e.g. us-west-004
  b2Bucket: need("DASH_B2_BUCKET"),
  b2KeyId: need("DASH_B2_KEY_ID"),
  b2AppKey: need("DASH_B2_APP_KEY"),
});

// PR-153 (r3): a WRITE-ONLY B2 key limited to ops/dashboard/panel/requests/ (files the founder's switch requests; reads nothing).
export const panelWriteConfig = () => ({
  writeKeyId: need("DASH_PANEL_B2_KEY_ID"),
  writeAppKey: need("DASH_PANEL_B2_APP_KEY"),
});

export const SNAPSHOT_KEY = "ops/dashboard/snapshot.json";
export const SESSION_COOKIE = "__Host-qd_session";
export const LOGIN_COOKIE = "__Host-qd_login";
// PR-158 go note 1: a viewing session lasts 24 hours from sign-in; using the page does not end it early, and nothing
// extends it past 24 hours. Switches still need a fresh Google sign-in (nonce) and the Telegram yes.
export const ABSOLUTE_SECONDS = 24 * 60 * 60;
export const IDLE_SECONDS = ABSOLUTE_SECONDS;
export const STALE_SECONDS = 30 * 60;
