import { NextResponse } from "next/server";
import { sessionCookie } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import {
  createUser,
  MIN_USERNAME_LENGTH,
  normalizeUsername,
  redeemInvitation,
} from "../../../../server/accounts/users";
import { MIN_PASSPHRASE_LENGTH } from "../../../../server/auth/passphrase";
import { createSession } from "../../../../server/auth/sessions";
import { clientKey, isLockedOut, recordFailure } from "../../../../server/auth/rate-limit";

export const dynamic = "force-dynamic";

/** Creates an account from an invitation: { code, username, passphrase }. There is no open sign-up. */
export async function POST(request: Request) {
  if (!process.env.ADMIN_TOKEN)
    return NextResponse.json({ error: "Server mode is off" }, { status: 503 });
  const key = clientKey(request);
  if (isLockedOut(key))
    return NextResponse.json(
      { error: "Trop d’essais, réessaie dans quelques minutes" },
      { status: 429 },
    );

  const body = (await request.json().catch(() => null)) as {
    code?: unknown;
    username?: unknown;
    passphrase?: unknown;
    deviceName?: unknown;
  } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  const username = typeof body?.username === "string" ? normalizeUsername(body.username) : "";
  const passphrase = typeof body?.passphrase === "string" ? body.passphrase : "";
  if (username.length < MIN_USERNAME_LENGTH)
    return NextResponse.json(
      { error: `L’identifiant doit faire au moins ${MIN_USERNAME_LENGTH} caractères` },
      { status: 400 },
    );
  if (passphrase.length < MIN_PASSPHRASE_LENGTH)
    return NextResponse.json(
      { error: `La passphrase doit faire au moins ${MIN_PASSPHRASE_LENGTH} caractères` },
      { status: 400 },
    );

  const db = getAccountsDb();
  // Check the name before burning the single-use code on a taken one.
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username))
    return NextResponse.json({ error: "Identifiant déjà pris" }, { status: 409 });
  if (!code || !redeemInvitation(db, code)) {
    recordFailure(key);
    return NextResponse.json({ error: "Invitation invalide ou expirée" }, { status: 401 });
  }
  const user = createUser(db, username, passphrase);
  if (!user) return NextResponse.json({ error: "Identifiant déjà pris" }, { status: 409 });
  const { token, session } = createSession(
    db,
    user.id,
    typeof body?.deviceName === "string" ? body.deviceName : "",
  );
  const res = NextResponse.json({ ok: true, session, token, username: user.username });
  res.headers.append("Set-Cookie", sessionCookie(request, token));
  return res;
}
