import { NextResponse } from "next/server";
import { sessionCookie } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { checkUserPassphrase, findLoginUser } from "../../../../server/accounts/users";
import { createSession } from "../../../../server/auth/sessions";
import {
  clearFailures,
  clientKey,
  isLockedOut,
  recordFailure,
} from "../../../../server/auth/rate-limit";

export const dynamic = "force-dynamic";

/** Login: username (optional while there is a single account) + passphrase. Opens a device session that never expires (until revoked). */
export async function POST(request: Request) {
  if (!process.env.ADMIN_TOKEN)
    return NextResponse.json({ error: "Server mode is off" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as {
    username?: unknown;
    passphrase?: unknown;
    deviceName?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const passphrase = typeof body?.passphrase === "string" ? body.passphrase : "";

  // Limit per address and per account name, so one address can't spread guesses and one name can't be hammered from many.
  const keys = [clientKey(request), `user:${username.trim().toLowerCase()}`];
  if (keys.some((k) => isLockedOut(k)))
    return NextResponse.json(
      { error: "Trop d’essais, réessaie dans quelques minutes" },
      { status: 429 },
    );

  const db = getAccountsDb();
  const user = findLoginUser(db, username);
  if (!user || !checkUserPassphrase(user, passphrase)) {
    for (const k of keys) recordFailure(k);
    return NextResponse.json({ error: "Identifiant ou passphrase incorrect" }, { status: 401 });
  }
  for (const k of keys) clearFailures(k);
  const { token, session } = createSession(
    db,
    user.id,
    typeof body?.deviceName === "string" ? body.deviceName : "",
  );
  const res = NextResponse.json({ ok: true, session, token, username: user.username });
  res.headers.append("Set-Cookie", sessionCookie(request, token));
  return res;
}
