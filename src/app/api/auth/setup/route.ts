import { NextResponse } from "next/server";
import { checkAdmin, sessionCookie } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import {
  createUser,
  findLoginUser,
  getOwner,
  normalizeUsername,
  setUserPassphrase,
  MIN_USERNAME_LENGTH,
} from "../../../../server/accounts/users";
import { MIN_PASSPHRASE_LENGTH } from "../../../../server/auth/passphrase";
import { createSession } from "../../../../server/auth/sessions";

export const dynamic = "force-dynamic";

/**
 * Defines the owner account (first call) or resets a passphrase (later calls: the owner's, or the one
 * named by `username`). Requires the admin token; also opens a session for this device.
 */
export async function POST(request: Request) {
  const denied = checkAdmin(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as {
    username?: unknown;
    passphrase?: unknown;
    deviceName?: unknown;
  } | null;
  const passphrase = typeof body?.passphrase === "string" ? body.passphrase : "";
  const username = typeof body?.username === "string" ? normalizeUsername(body.username) : "";
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    return NextResponse.json(
      { error: `La passphrase doit faire au moins ${MIN_PASSPHRASE_LENGTH} caractères` },
      { status: 400 },
    );
  }
  const db = getAccountsDb();
  const owner = getOwner(db);
  let user;
  if (!owner) {
    const name = username || "owner";
    if (name.length < MIN_USERNAME_LENGTH)
      return NextResponse.json(
        { error: `L’identifiant doit faire au moins ${MIN_USERNAME_LENGTH} caractères` },
        { status: 400 },
      );
    user = createUser(db, name, passphrase);
  } else {
    user = findLoginUser(db, username || owner.username);
    if (!user) return NextResponse.json({ error: "Compte inconnu" }, { status: 404 });
    setUserPassphrase(db, user.id, passphrase);
  }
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
