import { NextResponse } from "next/server";
import { authenticateOwner } from "../../../server/auth";
import { getAccountsDb } from "../../../server/accounts/db";
import { listUsers } from "../../../server/accounts/users";

export const dynamic = "force-dynamic";

/** Owner only: the accounts of this server (never their data). */
export async function GET(request: Request) {
  const auth = authenticateOwner(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ accounts: listUsers(getAccountsDb()), currentId: auth.user.id });
}
