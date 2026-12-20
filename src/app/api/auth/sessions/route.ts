import { NextResponse } from "next/server";
import { authenticate } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { createSession, listSessions, revokeSession } from "../../../../server/auth/sessions";

export const dynamic = "force-dynamic";

/** This account's devices (never another account's). */
export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json({
    sessions: listSessions(getAccountsDb(), auth.user.id),
    currentId: auth.session?.id ?? null,
  });
}

/** Revokes one of this account's device sessions: DELETE /api/auth/sessions?id=… */
export async function DELETE(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !revokeSession(getAccountsDb(), id, auth.user.id))
    return NextResponse.json({ error: "Unknown session" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Opens an extra named session for this account (e.g. an AI client): the token is returned once, only its hash is kept. */
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const body = (await request.json().catch(() => null)) as { deviceName?: unknown } | null;
  const { token, session } = createSession(
    getAccountsDb(),
    auth.user.id,
    typeof body?.deviceName === "string" ? body.deviceName : "",
  );
  return NextResponse.json({ ok: true, session, token });
}
