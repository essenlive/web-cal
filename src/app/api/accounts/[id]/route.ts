import { NextResponse } from "next/server";
import { authenticateOwner } from "../../../../server/auth";
import { getAccountsDb } from "../../../../server/accounts/db";
import { deleteUser, getUser } from "../../../../server/accounts/users";

export const dynamic = "force-dynamic";

/** Owner only: deletes another account with its sessions and its data. The owner account cannot be deleted. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticateOwner(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const db = getAccountsDb();
  const user = getUser(db, id);
  if (!user) return NextResponse.json({ error: "Compte inconnu" }, { status: 404 });
  if (user.isOwner)
    return NextResponse.json(
      { error: "Le compte propriétaire ne peut pas être supprimé" },
      { status: 400 },
    );
  deleteUser(db, user);
  return NextResponse.json({ ok: true });
}
