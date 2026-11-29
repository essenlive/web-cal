import { NextResponse } from "next/server";
import { getAccountsDb } from "../../../../server/accounts/db";
import { countUsers, getUser } from "../../../../server/accounts/users";
import { currentSession } from "../../../../server/auth";

export const dynamic = "force-dynamic";

/** What this deployment offers. The relay needs no configuration; the rest needs server mode (ADMIN_TOKEN). */
export function serverCapabilities(enabled: boolean) {
  return { relay: true, accounts: enabled, writeEvents: enabled, createCalendar: enabled, feeds: enabled };
}

/**
 * Public. Tells the client whether this deployment runs in server mode (ADMIN_TOKEN set),
 * whether an account exists yet, and who this browser's device session belongs to (if valid).
 */
export async function GET(request: Request) {
  const enabled = Boolean(process.env.ADMIN_TOKEN);
  if (!enabled) return NextResponse.json({ enabled, passphraseSet: false, authenticated: false, capabilities: serverCapabilities(enabled) });
  const db = getAccountsDb();
  const session = currentSession(request);
  const user = session ? getUser(db, session.userId) : null;
  return NextResponse.json({
    enabled,
    passphraseSet: countUsers(db) > 0,
    authenticated: user !== null,
    deviceName: user ? session?.deviceName ?? null : null,
    username: user?.username ?? null,
    isOwner: user?.isOwner ?? false,
    capabilities: serverCapabilities(enabled),
  });
}
