import { getAccountsDb } from "../../../../server/accounts/db";
import { listUsers, userDb } from "../../../../server/accounts/users";
import { getConfig } from "../../../../server/config/import";
import { getPresetIdByToken } from "../../../../server/feeds/tokens";
import { buildPresetFeed } from "../../../../server/feeds/ics-writer";
import type { Preset } from "../../../../types";

export const dynamic = "force-dynamic";

/** A feed token belongs to exactly one account's database: look it up in each, serve only that account's preset. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const users = process.env.ADMIN_TOKEN ? listUsers(getAccountsDb()) : [];
  for (const user of users.length ? users : [{ id: "owner", isOwner: true }]) {
    const db = userDb(user);
    const presetId = getPresetIdByToken(db, token);
    const preset = presetId
      ? (getConfig(db, "presets") as Preset[]).find((p) => p.id === presetId)
      : undefined;
    if (preset) {
      return new Response(buildPresetFeed(db, preset), {
        status: 200,
        headers: { "Content-Type": "text/calendar; charset=utf-8" },
      });
    }
  }
  return new Response("Not found", { status: 404 });
}
