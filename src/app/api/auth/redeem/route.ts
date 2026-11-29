import { NextResponse } from "next/server";
import { sessionCookie } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { getUser } from "../../../../server/accounts/users";
import { createSession, redeemPairingCode } from "../../../../server/auth/sessions";
import { clientKey, isLockedOut, recordFailure } from "../../../../server/auth/rate-limit";

export const dynamic = "force-dynamic";

/** Exchanges a pairing code (QR code or P2P link) for a device session of the same account on the scanning device. */
export async function POST(request: Request) {
  if (!process.env.ADMIN_TOKEN) return NextResponse.json({ error: "Server mode is off" }, { status: 503 });
  const key = clientKey(request);
  if (isLockedOut(key)) return NextResponse.json({ error: "Trop d’essais, réessaie dans quelques minutes" }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { code?: unknown; deviceName?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  const db = getAccountsDb();
  const userId = code ? redeemPairingCode(db, code) : null;
  const user = userId ? getUser(db, userId) : null;
  if (!user) {
    recordFailure(key);
    return NextResponse.json({ error: "Code invalide ou expiré" }, { status: 401 });
  }
  const { token, session } = createSession(db, user.id, typeof body?.deviceName === "string" ? body.deviceName : "");
  const res = NextResponse.json({ ok: true, session, token, username: user.username });
  res.headers.append("Set-Cookie", sessionCookie(request, token));
  return res;
}
