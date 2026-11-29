import { NextResponse } from "next/server";
import { authenticateOwner } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { createInvitation } from "../../../../server/accounts/users";

export const dynamic = "force-dynamic";

/** Owner only: a single-use invitation code (valid 7 days) for someone to create an account. */
export async function POST(request: Request) {
  const auth = authenticateOwner(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json(createInvitation(getAccountsDb(), auth.user.id));
}
