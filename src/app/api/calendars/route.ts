import { NextResponse } from "next/server";
import { authenticate } from "../../../server/auth";
import { addCaldavConnection } from "../../../server/config/caldav-accounts";
import { getConfig, getEndpoints } from "../../../server/config/import";
import { createCaldavConnector } from "../../../server/connectors/caldav";
import { refreshConnection } from "../../../server/aggregation/scheduler";
import type { Connection } from "../../../types";

export const dynamic = "force-dynamic";

/**
 * Creates a calendar on the CalDAV server behind an existing connection of this account, and adds it as a
 * new connection. Body: { connectionId, name, color? }.
 */
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const body = (await request.json().catch(() => null)) as {
    connectionId?: unknown;
    name?: unknown;
    color?: unknown;
  } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (typeof body?.connectionId !== "string" || !name)
    return NextResponse.json({ error: "Expected { connectionId, name, color? }" }, { status: 400 });

  const endpoint = getEndpoints(auth.db).find((e) => e.connectionId === body.connectionId);
  const source = (getConfig(auth.db, "connections") as Connection[]).find(
    (c) => c.id === body.connectionId,
  );
  if (!endpoint || !source)
    return NextResponse.json(
      { error: "Cette source n’est pas un serveur CalDAV inscriptible" },
      { status: 404 },
    );

  const color = typeof body.color === "string" && body.color ? body.color : source.color;
  try {
    const created = await createCaldavConnector(endpoint).createCalendar!(name, color);
    const connection = addCaldavConnection(auth.db, {
      name,
      color,
      url: endpoint.url,
      username: endpoint.username,
      password: endpoint.password,
      calendar: created.id,
    });
    await refreshConnection(auth.db, connection);
    return NextResponse.json({ connection: { id: connection.id, name, color } }, { status: 201 });
  } catch (err) {
    const status = (err as { status?: number }).status;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: status === 403 ? 403 : 502 },
    );
  }
}
