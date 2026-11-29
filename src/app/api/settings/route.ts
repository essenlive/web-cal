import { NextResponse } from "next/server";
import { getSettings } from "../../../server/config/settings";
import { authenticate } from "../../../server/auth";

export const dynamic = "force-dynamic";

/** The server's settings with one revision per section (see server/config/settings.ts). Endpoint credentials are never included. */
export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json(getSettings(auth.db));
}
