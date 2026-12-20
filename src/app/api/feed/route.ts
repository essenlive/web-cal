import { NextResponse } from "next/server";
import { authenticate } from "../../../server/auth";
import { getConfig } from "../../../server/config/import";
import { ensureToken } from "../../../server/feeds/tokens";
import type { Preset } from "../../../types";

export const dynamic = "force-dynamic";

/** The `.ics` feed path of each of this account's presets, by preset id (the token is the secret: auth required). */
export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const feeds = Object.fromEntries(
    (getConfig(auth.db, "presets") as Preset[]).map((p) => [
      p.id,
      `/api/feed/${ensureToken(auth.db, p.id).token}`,
    ]),
  );
  return NextResponse.json({ feeds });
}
