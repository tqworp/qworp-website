// Session: a signed (HS256) cookie holding only the sign-in time and the last-seen time. No name, no email.
// Idle timeout 30 min, absolute 8 h. Cookie: __Host-, httpOnly, Secure, SameSite=Strict, Path=/.
import { SignJWT, jwtVerify } from "jose";
import { ABSOLUTE_SECONDS, IDLE_SECONDS, SESSION_COOKIE } from "./config";

export type Session = { iat: number; last: number };

const key = (secret: string) => {
  const raw = Uint8Array.from(Buffer.from(secret, "base64"));
  if (raw.length < 32) throw new Error("DASH_SESSION_SECRET must be at least 32 bytes");
  return raw;
};

export async function issue(secret: string, iat: number, now: number): Promise<string> {
  return new SignJWT({ last: now })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(iat)
    .setAudience("qworp-dashboard")
    .setExpirationTime(Math.min(iat + ABSOLUTE_SECONDS, now + IDLE_SECONDS))
    .sign(key(secret));
}

export async function verify(secret: string, token: string | undefined, now: number): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      audience: "qworp-dashboard",
      algorithms: ["HS256"],
      currentDate: new Date(now * 1000),
    });
    const iat = Number(payload.iat), last = Number(payload.last);
    if (!Number.isFinite(iat) || !Number.isFinite(last)) return null;
    if (now - iat > ABSOLUTE_SECONDS || now - last > IDLE_SECONDS) return null;
    return { iat, last };
  } catch {
    return null;
  }
}

export const sessionCookie = (value: string, maxAge: number) => ({
  name: SESSION_COOKIE,
  value,
  httpOnly: true,
  secure: true,
  sameSite: "strict" as const,
  path: "/",
  maxAge,
});
