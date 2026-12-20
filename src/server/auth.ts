import { NextResponse } from "next/server";
import type { SqliteDb } from "./config/db";
import { getAccountsDb } from "./accounts/db";
import { getOwner, getUser, userDb, type User } from "./accounts/users";
import { findSession, SESSION_COOKIE, type DeviceSession } from "./auth/sessions";

function hasAdminToken(request: Request): boolean {
  const adminToken = process.env.ADMIN_TOKEN;
  return Boolean(adminToken) && request.headers.get("authorization") === `Bearer ${adminToken}`;
}

/** The device-session token a request carries: `Authorization: Bearer <token>` (cross-origin clients) or the session cookie. */
export function sessionTokenOf(request: Request): string | null {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer && bearer !== process.env.ADMIN_TOKEN) return bearer;
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

/** The device session carried by the request (bearer token or cookie), if it is still valid. */
export function currentSession(request: Request): DeviceSession | null {
  const token = sessionTokenOf(request);
  return token ? findSession(getAccountsDb(), token) : null;
}

export type Auth =
  | {
      ok: true;
      user: User;
      /** This account's own data database. */ db: SqliteDb;
      session: DeviceSession | null;
      admin: boolean;
    }
  | { ok: false; response: NextResponse };

/**
 * Who is calling, and which database is theirs. A device session (bearer or cookie) is an account:
 * everything it reads or writes goes through that account's database, never another's. The admin
 * token acts on the owner's data (scripts such as /api/admin/import) and administers accounts.
 */
export function authenticate(request: Request): Auth {
  if (!process.env.ADMIN_TOKEN)
    return {
      ok: false,
      response: NextResponse.json(
        { error: "ADMIN_TOKEN is not configured on the server" },
        { status: 503 },
      ),
    };
  const session = currentSession(request);
  if (session) {
    const user = getUser(getAccountsDb(), session.userId);
    if (user) return { ok: true, user, db: userDb(user), session, admin: false };
  }
  if (hasAdminToken(request)) {
    const owner = getOwner(getAccountsDb()) ?? {
      id: "owner",
      username: "owner",
      isOwner: true,
      createdAt: 0,
    };
    return { ok: true, user: owner, db: userDb(owner), session: null, admin: true };
  }
  return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
}

/** Like `authenticate`, but only the owner (or the admin token) passes: account management. */
export function authenticateOwner(request: Request): Auth {
  const auth = authenticate(request);
  if (!auth.ok) return auth;
  if (auth.admin || auth.user.isOwner) return auth;
  return {
    ok: false,
    response: NextResponse.json({ error: "Réservé au propriétaire" }, { status: 403 }),
  };
}

/** Null when the request carries the admin bearer token (bootstrap and scripts only — a device session is not enough). */
export function checkAdmin(request: Request): NextResponse | null {
  if (!process.env.ADMIN_TOKEN)
    return NextResponse.json(
      { error: "ADMIN_TOKEN is not configured on the server" },
      { status: 503 },
    );
  if (hasAdminToken(request)) return null;
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** Set-Cookie value for a device session: HttpOnly, no expiry on the server, ~400 days in the browser. */
export function sessionCookie(request: Request, token: string): string {
  const secure =
    new URL(request.url).protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000${secure ? "; Secure" : ""}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
