import { NextResponse } from "next/server";
import { authenticate } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { createPairingCode } from "../../../../server/auth/sessions";

export const dynamic = "force-dynamic";

/** Creates a single-use pairing code (valid 5 minutes) for another device of this account: shown as a QR code or sent through the P2P link. */
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json(createPairingCode(getAccountsDb(), auth.user.id));
}
