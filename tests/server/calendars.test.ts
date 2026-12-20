import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../../src/server/config/db";
import { openAccountsDb } from "../../src/server/accounts/db";
import { createUser } from "../../src/server/accounts/users";
import { createSession } from "../../src/server/auth/sessions";

process.env.WEBCAL_USERS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "overcal-cal-"));
process.env.ADMIN_TOKEN = "admin-secret";
process.env.SECRET_KEY = "test-key";
const db = openDb(":memory:");
const accounts = openAccountsDb(":memory:");
vi.mock("../../src/server/config/db", async (orig) => ({
  ...(await orig<typeof import("../../src/server/config/db")>()),
  getDb: () => db,
}));
vi.mock("../../src/server/accounts/db", async (orig) => ({
  ...(await orig<typeof import("../../src/server/accounts/db")>()),
  getAccountsDb: () => accounts,
}));

const created: string[] = [];
vi.mock("../../src/server/connectors/caldav", () => ({
  createCaldavConnector: (endpoint: { url: string; calendar?: string }) => ({
    listCalendars: async () =>
      endpoint.url.includes("empty")
        ? []
        : [
            { id: `${endpoint.url}/perso/`, name: "Perso" },
            { id: `${endpoint.url}/travail/`, name: "Travail" },
          ],
    getEvents: async () => [],
    createCalendar: async (name: string) => {
      created.push(name);
      return { id: `${endpoint.url}/${name.toLowerCase()}-abc123/`, name };
    },
  }),
}));

import { POST as addServer } from "../../src/app/api/caldav/route";
import { POST as addCalendar } from "../../src/app/api/calendars/route";
import { getConfig, getEndpoints } from "../../src/server/config/import";
import { getRevs } from "../../src/server/config/settings";
import { userDb } from "../../src/server/accounts/users";

const url = "http://localhost/api/x";
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

let ownerAuth: Record<string, string>;
let guestAuth: Record<string, string>;
let guestId: string;

beforeEach(() => {
  accounts.exec("DELETE FROM sessions; DELETE FROM users;");
  db.exec("DELETE FROM config; DELETE FROM config_rev; DELETE FROM source_snapshots;");
  delete process.env.CALDAV_ALLOWED_HOSTS;
  created.length = 0;
  const owner = createUser(accounts, "Quentin", "owner long pass")!;
  const guest = createUser(accounts, "Camille", "guest long pass")!;
  guestId = guest.id;
  ownerAuth = { authorization: `Bearer ${createSession(accounts, owner.id, "Mac").token}` };
  guestAuth = { authorization: `Bearer ${createSession(accounts, guest.id, "Phone").token}` };
});

const server = {
  name: "Maison",
  color: "#336699",
  url: "http://radicale.lan:5232/quentin",
  username: "quentin",
  password: "s3cret",
};

describe("adding a CalDAV server", () => {
  it("creates one connection per calendar, keeping the credentials server-side and encrypted", async () => {
    const res = await addServer(post(server, ownerAuth));
    expect(res.status).toBe(201);
    const { connections } = (await res.json()) as {
      connections: Array<{ id: string; name: string }>;
    };
    expect(connections.map((c) => c.name)).toEqual(["Perso", "Travail"]);

    const stored = getConfig(db, "connections") as Array<{
      id: string;
      url: string;
      serverOnly?: boolean;
    }>;
    expect(stored.every((c) => c.serverOnly && c.url === "")).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("s3cret");
    expect(db.prepare("SELECT json FROM config WHERE key = 'endpoints'").get()).not.toMatchObject({
      json: expect.stringContaining("s3cret"),
    });
    expect(getEndpoints(db).map((e) => e.password)).toEqual(["s3cret", "s3cret"]);
    expect(getRevs(db).connections).toBe(2);
  });

  it("creates a first calendar when the server holds none", async () => {
    const res = await addServer(post({ ...server, url: "http://radicale.lan/empty" }, ownerAuth));
    expect(res.status).toBe(201);
    expect(created).toEqual(["Maison"]);
    expect(getConfig(db, "connections")).toHaveLength(1);
  });

  it("only lets the owner choose the address, unless hosts are allowed", async () => {
    expect((await addServer(post(server, guestAuth))).status).toBe(403);
    process.env.CALDAV_ALLOWED_HOSTS = "radicale.lan";
    expect((await addServer(post(server, guestAuth))).status).toBe(201);
    // …and it landed in the guest's own database, not the owner's.
    expect(getConfig(db, "connections")).toHaveLength(0);
    expect(getConfig(userDb({ id: guestId, isOwner: false }), "connections")).toHaveLength(2);
  });

  it("rejects incomplete or non-http input", async () => {
    expect((await addServer(post({ ...server, url: "ftp://x" }, ownerAuth))).status).toBe(400);
    expect((await addServer(post({ ...server, password: "" }, ownerAuth))).status).toBe(400);
    expect((await addServer(post(server))).status).toBe(401);
  });
});

describe("creating a calendar", () => {
  it("adds a new connection on the same server, with the same credentials", async () => {
    const { connections } = (await (await addServer(post(server, ownerAuth))).json()) as {
      connections: Array<{ id: string }>;
    };
    const res = await addCalendar(
      post({ connectionId: connections[0].id, name: "Vacances", color: "#ff0000" }, ownerAuth),
    );
    expect(res.status).toBe(201);
    expect(created).toEqual(["Vacances"]);
    const endpoint = getEndpoints(db).find((e) => e.calendar?.includes("vacances-abc123"))!;
    expect(endpoint).toMatchObject({ username: "quentin", password: "s3cret" });
    expect((getConfig(db, "connections") as Array<{ name: string }>).map((c) => c.name)).toContain(
      "Vacances",
    );
  });

  it("refuses a source that is not a writable CalDAV one, or another account's", async () => {
    const { connections } = (await (await addServer(post(server, ownerAuth))).json()) as {
      connections: Array<{ id: string }>;
    };
    expect((await addCalendar(post({ connectionId: "nope", name: "X" }, ownerAuth))).status).toBe(
      404,
    );
    // Camille cannot reach Quentin's connection: it is not in her database.
    expect(
      (await addCalendar(post({ connectionId: connections[0].id, name: "X" }, guestAuth))).status,
    ).toBe(404);
    expect((await addCalendar(post({ connectionId: connections[0].id }, ownerAuth))).status).toBe(
      400,
    );
  });
});
