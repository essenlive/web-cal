import { NextResponse } from "next/server";
import { clearedSessionCookie, currentSession } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { revokeSession } from "../../../../server/auth/sessions";

export const dynamic = "force-dynamic";

/** Ends this device's session (revokes it server-side and clears the cookie). */
export async function POST(request: Request) {
  const session = currentSession(request);
  if (session) revokeSession(getAccountsDb(), session.id, session.userId);
  const res = NextResponse.json({ ok: true });
  res.headers.append("Set-Cookie", clearedSessionCookie());
  return res;
}
