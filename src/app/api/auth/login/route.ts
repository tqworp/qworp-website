import { NextRequest, NextResponse } from "next/server";
import { dashConfig, LOGIN_COOKIE } from "@/lib/dash/config";
import { authUrl, pkceChallenge, random } from "@/lib/dash/google";
import { allow } from "@/lib/dash/ratelimit";

export async function GET(req: NextRequest) {
  const c = dashConfig();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(ip)) return new NextResponse("Too many sign-in attempts. Try again in 15 minutes.", { status: 429 });
  const state = random(), nonce = random(), verifier = random(48);
  const res = NextResponse.redirect(
    authUrl({ clientId: c.googleClientId, redirectUri: `${c.baseUrl}/api/auth/callback`, state, nonce, challenge: await pkceChallenge(verifier) }),
  );
  // Lax: Google's redirect back is a cross-site top-level GET; the cookie lives 10 minutes and holds no identity.
  res.cookies.set({ name: LOGIN_COOKIE, value: `${state}.${nonce}.${verifier}`, httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  res.headers.set("cache-control", "no-store");
  return res;
}
