import { NextResponse } from "next/server";
import { authenticate } from "../../../server/auth";
import { addCaldavConnection, mayUseCaldavUrl } from "../../../server/config/caldav-accounts";
import { createCaldavConnector } from "../../../server/connectors/caldav";
import { refreshConnection } from "../../../server/aggregation/scheduler";

export const dynamic = "force-dynamic";

/**
 * Adds a CalDAV server (Radicale, Nextcloud…): one connection per calendar it holds, or a first calendar
 * named after the server when it holds none. Body: { name, color, url, username, password }.
 */
export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (k: string) => (typeof body?.[k] === "string" ? (body[k] as string).trim() : "");
  const [name, color, url, username] = [
    text("name"),
    text("color") || "#6366f1",
    text("url"),
    text("username"),
  ];
  const password = typeof body?.password === "string" ? body.password : "";
  if (!name || !url || !username || !password || !/^https?:\/\//i.test(url)) {
    return NextResponse.json(
      { error: "Expected { name, url (http/https), username, password }" },
      { status: 400 },
    );
  }
  if (!mayUseCaldavUrl(auth.user.isOwner || auth.admin, url)) {
    return NextResponse.json(
      { error: "Ce serveur CalDAV n’est pas autorisé pour ce compte (CALDAV_ALLOWED_HOSTS)" },
      { status: 403 },
    );
  }

  const probe = createCaldavConnector({
    connectionId: "probe",
    kind: "caldav",
    url,
    username,
    password,
  });
  try {
    let calendars = await probe.listCalendars();
    if (calendars.length === 0) calendars = [await probe.createCalendar!(name, color)];
    const connections = calendars.map((cal) =>
      addCaldavConnection(auth.db, {
        name: calendars.length === 1 ? name : cal.name,
        color,
        url,
        username,
        password,
        calendar: cal.id,
      }),
    );
    for (const conn of connections) await refreshConnection(auth.db, conn);
    return NextResponse.json(
      { connections: connections.map((c) => ({ id: c.id, name: c.name, color: c.color })) },
      { status: 201 },
    );
  } catch (err) {
    const status = (err as { status?: number }).status;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: status === 403 ? 403 : 502 },
    );
  }
}
