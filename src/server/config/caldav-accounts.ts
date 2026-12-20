import { randomUUID } from "node:crypto";
import type { SqliteDb } from "./db";
import { getConfig } from "./import";
import { encryptSecret } from "./secrets";
import type { CaldavEndpoint } from "../connectors/types";
import type { Connection } from "../../types";

/** Hosts non-owner accounts may point a CalDAV connection at (comma-separated, e.g. "radicale,cal.example.fr"). Empty = owner only. */
export function allowedCaldavHosts(): string[] {
  return (process.env.CALDAV_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The server fetches whatever URL it is given, from inside the homelab network. So only the owner may
 * choose any address; other accounts are limited to the hosts the owner allowed.
 */
export function mayUseCaldavUrl(isOwner: boolean, url: string): boolean {
  if (isOwner) return true;
  try {
    return allowedCaldavHosts().includes(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Adds a read/write CalDAV source: a connection the browser sees by id (its URL and credentials stay on the
 * server) and the endpoint that carries them. Bumps the connections revision so other devices pick it up.
 */
export function addCaldavConnection(
  db: SqliteDb,
  input: {
    name: string;
    color: string;
    url: string;
    username: string;
    password: string;
    calendar?: string;
  },
): Connection {
  const id = `caldav-${randomUUID().slice(0, 8)}`;
  const connection = {
    type: "webcal",
    id,
    name: input.name,
    color: input.color,
    url: "",
    serverOnly: true,
  } as Connection;
  const endpoint: CaldavEndpoint = {
    connectionId: id,
    kind: "caldav",
    url: input.url,
    username: input.username,
    password: encryptSecret(input.password),
    calendar: input.calendar,
  };
  db.transaction(() => {
    const upsert = db.prepare(
      "INSERT INTO config (key, json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json",
    );
    const bump = db.prepare(
      "INSERT INTO config_rev (key, rev) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET rev = rev + 1",
    );
    upsert.run(
      "connections",
      JSON.stringify([...(getConfig(db, "connections") as Connection[]), connection]),
    );
    upsert.run(
      "endpoints",
      JSON.stringify([...(getConfig(db, "endpoints") as CaldavEndpoint[]), endpoint]),
    );
    bump.run("connections");
  })();
  return connection;
}
