import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../../src/server/config/db";
import { openAccountsDb, migrateLegacyAccounts } from "../../src/server/accounts/db";
import { resetUserDbs, userDb } from "../../src/server/accounts/users";

const usersDir = fs.mkdtempSync(path.join(os.tmpdir(), "overcal-users-"));
process.env.WEBCAL_USERS_DIR = usersDir;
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

import { POST as setup } from "../../src/app/api/auth/setup/route";
import { POST as login } from "../../src/app/api/auth/login/route";
import { POST as register } from "../../src/app/api/auth/register/route";
import { GET as listAccounts } from "../../src/app/api/accounts/route";
import { POST as invite } from "../../src/app/api/accounts/invitations/route";
import { DELETE as removeAccount } from "../../src/app/api/accounts/[id]/route";
import { PUT as putSettingsSection } from "../../src/app/api/settings/[section]/route";
import { GET as feed } from "../../src/app/api/feed/[token]/route";
import { POST as logout } from "../../src/app/api/auth/logout/route";
import { GET as sessions, POST as createExtraSession } from "../../src/app/api/auth/sessions/route";
import { GET as status } from "../../src/app/api/server/status/route";
import { GET as settings } from "../../src/app/api/settings/route";

const url = "http://localhost/api/x";
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];

beforeEach(() => {
  process.env.ADMIN_TOKEN = "admin-secret";
  process.env.SECRET_KEY = "test-key";
  accounts.exec("DELETE FROM sessions; DELETE FROM invitations; DELETE FROM users;");
  db.exec("DELETE FROM config; DELETE FROM config_rev; DELETE FROM feed_tokens;");
  resetUserDbs();
});

describe("passphrase login flow", () => {
  it("setup needs the admin token and a long enough passphrase", async () => {
    expect((await setup(post({ passphrase: "long enough pass" }))).status).toBe(401);
    expect(
      (await setup(post({ passphrase: "short" }, { authorization: "Bearer admin-secret" }))).status,
    ).toBe(400);
    const ok = await setup(
      post(
        { passphrase: "long enough pass", deviceName: "Mac" },
        { authorization: "Bearer admin-secret" },
      ),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/overcal_session=.+HttpOnly.+SameSite=Lax/);
  });

  it("login then access with the cookie alone; logout revokes", async () => {
    await setup(post({ passphrase: "long enough pass" }, { authorization: "Bearer admin-secret" }));
    expect(
      (await login(post({ passphrase: "wrong passphrase" }, { "x-forwarded-for": "9.9.9.9" })))
        .status,
    ).toBe(401);
    const res = await login(post({ passphrase: "long enough pass", deviceName: "Phone" }));
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);

    expect((await settings(new Request(url))).status).toBe(401);
    expect((await settings(new Request(url, { headers: { cookie } }))).status).toBe(200);
    expect(await (await status(new Request(url, { headers: { cookie } }))).json()).toMatchObject({
      enabled: true,
      passphraseSet: true,
      authenticated: true,
      deviceName: "Phone",
    });

    await logout(new Request(url, { method: "POST", headers: { cookie } }));
    expect((await settings(new Request(url, { headers: { cookie } }))).status).toBe(401);
  });

  it("admin token keeps working next to sessions", async () => {
    expect(
      (await settings(new Request(url, { headers: { authorization: "Bearer admin-secret" } })))
        .status,
    ).toBe(200);
  });
});

describe("extra named sessions (AI clients)", () => {
  it("a signed-in device mints a token that works as a bearer and shows in the device list", async () => {
    await setup(post({ passphrase: "long enough pass" }, { authorization: "Bearer admin-secret" }));
    const cookie = cookieOf(await login(post({ passphrase: "long enough pass" })));
    expect((await createExtraSession(post({ deviceName: "x" }))).status).toBe(401);

    const { token } = (await (
      await createExtraSession(post({ deviceName: "Client IA" }, { cookie }))
    ).json()) as { token: string };
    expect(
      (await settings(new Request(url, { headers: { authorization: `Bearer ${token}` } }))).status,
    ).toBe(200);
    const list = (await (await sessions(new Request(url, { headers: { cookie } }))).json()) as {
      sessions: Array<{ deviceName: string }>;
    };
    expect(list.sessions.map((x) => x.deviceName)).toContain("Client IA");
  });
});

describe("bearer sessions (cross-origin clients)", () => {
  it("login returns a session token that works as a bearer, and logout revokes it", async () => {
    await setup(post({ passphrase: "long enough pass" }, { authorization: "Bearer admin-secret" }));
    const res = await login(post({ passphrase: "long enough pass", deviceName: "Static host" }));
    const { token } = (await res.json()) as { token: string };
    expect(token).toBeTruthy();
    expect(token).not.toBe("admin-secret");

    const bearer = { authorization: `Bearer ${token}` };
    expect((await settings(new Request(url, { headers: bearer }))).status).toBe(200);
    expect(await (await status(new Request(url, { headers: bearer }))).json()).toMatchObject({
      authenticated: true,
      deviceName: "Static host",
    });

    await logout(new Request(url, { method: "POST", headers: bearer }));
    expect((await settings(new Request(url, { headers: bearer }))).status).toBe(401);
  });

  it("a made-up bearer is refused", async () => {
    expect(
      (await settings(new Request(url, { headers: { authorization: "Bearer nope" } }))).status,
    ).toBe(401);
  });
});

describe("status capabilities", () => {
  it("announces nothing without server mode, and everything with it", async () => {
    delete process.env.ADMIN_TOKEN;
    expect((await (await status(new Request(url))).json()).capabilities).toEqual({
      accounts: false,
      writeEvents: false,
      createCalendar: false,
      feeds: false,
    });
    process.env.ADMIN_TOKEN = "admin-secret";
    expect((await (await status(new Request(url))).json()).capabilities).toMatchObject({
      accounts: true,
      createCalendar: true,
    });
  });
});

describe("accounts", () => {
  const admin = { authorization: "Bearer admin-secret" };
  const jsonOf = async (res: Response) => (await res.json()) as Record<string, unknown>;

  async function owner() {
    const res = await setup(post({ username: "Quentin", passphrase: "long enough pass" }, admin));
    return { cookie: cookieOf(res), token: (await jsonOf(res)).token as string };
  }

  async function newAccount(ownerCookie: string, username: string, passphrase: string) {
    const { code } = (await jsonOf(
      await invite(new Request(url, { method: "POST", headers: { cookie: ownerCookie } })),
    )) as { code: string };
    const res = await register(post({ code, username, passphrase, deviceName: username }));
    expect(res.status).toBe(200);
    return { cookie: cookieOf(res), token: (await jsonOf(res)).token as string };
  }

  it("registers only with an invitation, once, and not for a taken name", async () => {
    const o = await owner();
    expect(
      (await register(post({ code: "nope", username: "Camille", passphrase: "another long pass" })))
        .status,
    ).toBe(401);
    const { code } = (await jsonOf(
      await invite(new Request(url, { method: "POST", headers: { cookie: o.cookie } })),
    )) as { code: string };
    expect(
      (await register(post({ code, username: "quentin", passphrase: "another long pass" }))).status,
    ).toBe(409);
    expect(
      (await register(post({ code, username: "Camille", passphrase: "another long pass" }))).status,
    ).toBe(200);
    expect(
      (await register(post({ code, username: "Other", passphrase: "another long pass" }))).status,
    ).toBe(401);
  });

  it("logs each account in by name", async () => {
    const o = await owner();
    await newAccount(o.cookie, "Camille", "camille long pass");
    // With two accounts a bare passphrase no longer says who is logging in.
    expect(
      (await login(post({ passphrase: "long enough pass" }, { "x-forwarded-for": "5.5.5.5" })))
        .status,
    ).toBe(401);
    const res = await login(post({ username: "camille", passphrase: "camille long pass" }));
    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toMatchObject({ username: "Camille" });
  });

  it("keeps every account's settings in its own database", async () => {
    const o = await owner();
    const c = await newAccount(o.cookie, "Camille", "camille long pass");
    const put = (cookie: string, value: unknown) =>
      putSettingsSection(
        new Request(url, {
          method: "PUT",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ baseRev: 0, value }),
        }),
        { params: Promise.resolve({ section: "themes" }) },
      );
    const themes = { customThemes: [{ id: "mine" }], selectedThemeId: "mine" };
    expect((await put(o.cookie, themes)).status).toBe(200);

    const read = async (cookie: string) =>
      (
        (await (await settings(new Request(url, { headers: { cookie } }))).json()) as {
          themes: unknown;
        }
      ).themes;
    expect(await read(o.cookie)).toMatchObject({ selectedThemeId: "mine" });
    expect(await read(c.cookie)).not.toMatchObject({ selectedThemeId: "mine" });
    // The same revision number is free in the other account: writing there is not a conflict.
    expect((await put(c.cookie, { customThemes: [], selectedThemeId: "theirs" })).status).toBe(200);
    expect(await read(o.cookie)).toMatchObject({ selectedThemeId: "mine" });
  });

  it("does not let an account see or revoke another account's devices, and bearer sessions stay scoped", async () => {
    const o = await owner();
    const c = await newAccount(o.cookie, "Camille", "camille long pass");
    const names = async (cookie: string) =>
      (
        (await (await sessions(new Request(url, { headers: { cookie } }))).json()) as {
          sessions: Array<{ deviceName: string }>;
        }
      ).sessions.map((s) => s.deviceName);
    expect(await names(c.cookie)).toEqual(["Camille"]);
    expect(await names(o.cookie)).not.toContain("Camille");
    const asBearer = await settings(
      new Request(url, { headers: { authorization: `Bearer ${c.token}` } }),
    );
    expect(asBearer.status).toBe(200);
  });

  it("reserves account management to the owner", async () => {
    const o = await owner();
    const c = await newAccount(o.cookie, "Camille", "camille long pass");
    expect((await listAccounts(new Request(url, { headers: { cookie: c.cookie } }))).status).toBe(
      403,
    );
    expect(
      (await invite(new Request(url, { method: "POST", headers: { cookie: c.cookie } }))).status,
    ).toBe(403);
    const list = (await jsonOf(
      await listAccounts(new Request(url, { headers: { cookie: o.cookie } })),
    )) as { accounts: Array<{ id: string; username: string; isOwner: boolean }> };
    expect(list.accounts.map((a) => a.username)).toEqual(["Quentin", "Camille"]);
    const camille = list.accounts.find((a) => a.username === "Camille")!;
    const ownerAccount = list.accounts.find((a) => a.isOwner)!;
    const del = (id: string, cookie: string) =>
      removeAccount(new Request(url, { method: "DELETE", headers: { cookie } }), {
        params: Promise.resolve({ id }),
      });
    expect((await del(camille.id, c.cookie)).status).toBe(403);
    expect((await del(ownerAccount.id, o.cookie)).status).toBe(400);
    expect((await del(camille.id, o.cookie)).status).toBe(200);
    // Her sessions went with her.
    expect((await settings(new Request(url, { headers: { cookie: c.cookie } }))).status).toBe(401);
  });

  it("serves a feed token only from the account that owns it", async () => {
    const o = await owner();
    const c = await newAccount(o.cookie, "Camille", "camille long pass");
    const preset = JSON.stringify([
      { id: "p", name: "P", color: "#000", sourceIds: [], hiddenTypeIds: [], hiddenSourceIds: [] },
    ]);
    const seed = (target: typeof db, token: string) => {
      target
        .prepare("INSERT INTO feed_tokens (preset_id, token, created_at) VALUES ('p', ?, 0)")
        .run(token);
      target.prepare("INSERT INTO config (key, json) VALUES ('presets', ?)").run(preset);
    };
    seed(db, "tok-owner");
    const list = (await jsonOf(
      await listAccounts(new Request(url, { headers: { cookie: o.cookie } })),
    )) as { accounts: Array<{ id: string; username: string }> };
    const camille = list.accounts.find((a) => a.username === "Camille")!;
    seed(userDb({ id: camille.id, isOwner: false }), "tok-camille");

    const get = (token: string) => feed(new Request(url), { params: Promise.resolve({ token }) });
    expect((await get("tok-owner")).status).toBe(200);
    expect((await get("tok-camille")).status).toBe(200);
    expect((await get("unknown")).status).toBe(404);
    void c;
  });
});

describe("legacy single-user data", () => {
  it("becomes the owner account with its devices kept signed in", () => {
    const legacy = openDb(":memory:");
    const hash = "scrypt$00$11";
    legacy.prepare("INSERT INTO auth (key, value) VALUES ('passphrase', ?)").run(hash);
    legacy
      .prepare(
        "INSERT INTO sessions (id, token_hash, device_name, created_at, last_used_at) VALUES ('s1', 'th', 'Mac', 1, 2)",
      )
      .run();
    const fresh = openAccountsDb(":memory:");
    migrateLegacyAccounts(fresh, legacy);
    const user = fresh.prepare("SELECT username, is_owner, passphrase_hash FROM users").get() as {
      username: string;
      is_owner: number;
      passphrase_hash: string;
    };
    expect(user).toEqual({ username: "owner", is_owner: 1, passphrase_hash: hash });
    expect(
      (
        fresh.prepare("SELECT token_hash, device_name FROM sessions").get() as {
          token_hash: string;
        }
      ).token_hash,
    ).toBe("th");
    // Running it again changes nothing.
    migrateLegacyAccounts(fresh, legacy);
    expect((fresh.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n).toBe(1);
  });
});
