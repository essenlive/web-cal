import { describe, it, expect, beforeEach } from "vitest";
import { openAccountsDb } from "../../src/server/accounts/db";
import { createUser, findLoginUser, checkUserPassphrase, createInvitation, redeemInvitation, INVITATION_TTL_MS, getOwner, countUsers } from "../../src/server/accounts/users";
import { hashPassphrase, verifyPassphraseHash } from "../../src/server/auth/passphrase";
import { createPairingCode, createSession, findSession, listSessions, PAIRING_TTL_MS, redeemPairingCode, revokeSession } from "../../src/server/auth/sessions";
import { clearFailures, isLockedOut, recordFailure } from "../../src/server/auth/rate-limit";

describe("passphrase", () => {
  it("hashes with a salt and verifies", () => {
    const a = hashPassphrase("correct horse battery");
    expect(a).not.toContain("correct horse");
    expect(a).not.toBe(hashPassphrase("correct horse battery"));
    expect(verifyPassphraseHash("correct horse battery", a)).toBe(true);
    expect(verifyPassphraseHash("wrong passphrase!", a)).toBe(false);
    expect(verifyPassphraseHash("x", "garbage")).toBe(false);
  });

  it("belongs to a user; the first one is the owner and names are unique", () => {
    const db = openAccountsDb(":memory:");
    expect(countUsers(db)).toBe(0);
    const owner = createUser(db, "Quentin", "first passphrase")!;
    expect(owner.isOwner).toBe(true);
    const other = createUser(db, "Camille", "other passphrase")!;
    expect(other.isOwner).toBe(false);
    expect(createUser(db, "quentin", "x passphrase")).toBeNull();
    expect(getOwner(db)?.id).toBe(owner.id);

    const found = findLoginUser(db, "QUENTIN")!;
    expect(checkUserPassphrase(found, "first passphrase")).toBe(true);
    expect(checkUserPassphrase(found, "other passphrase")).toBe(false);
    // An omitted name only resolves while there is a single account.
    expect(findLoginUser(db, "")).toBeNull();
  });
});

describe("invitations", () => {
  it("are single-use and expire after a week", () => {
    const db = openAccountsDb(":memory:");
    const { code, expiresAt } = createInvitation(db, "owner", 0);
    expect(expiresAt).toBe(INVITATION_TTL_MS);
    expect(redeemInvitation(db, code, 1_000)).toBe(true);
    expect(redeemInvitation(db, code, 1_000)).toBe(false);
    const late = createInvitation(db, "owner", 0);
    expect(redeemInvitation(db, late.code, INVITATION_TTL_MS + 1)).toBe(false);
    expect(redeemInvitation(db, "unknown")).toBe(false);
  });
});

describe("sessions", () => {
  it("never expire, are per device and revocable", () => {
    const db = openAccountsDb(":memory:");
    const u = createUser(db, "Quentin", "first passphrase")!;
    const a = createSession(db, u.id, "Mac · Firefox", 1_000);
    const b = createSession(db, u.id, "", 2_000);
    expect(b.session.deviceName).toBe("Appareil");
    // Far in the future (years later) the session is still valid.
    expect(findSession(db, a.token, 1_000 + 5 * 365 * 86_400_000)?.id).toBe(a.session.id);
    expect(findSession(db, "nope")).toBeNull();
    expect(listSessions(db, u.id).map((s) => s.deviceName)).toEqual(["Mac · Firefox", "Appareil"]);
    expect(revokeSession(db, a.session.id, u.id)).toBe(true);
    expect(findSession(db, a.token)).toBeNull();
    expect(findSession(db, b.token)?.id).toBe(b.session.id);
    expect(revokeSession(db, a.session.id, u.id)).toBe(false);
  });

  it("keeps one account's sessions from another's", () => {
    const db = openAccountsDb(":memory:");
    const a = createUser(db, "Alice", "alice passphrase")!;
    const b = createUser(db, "Bobby", "bobby passphrase")!;
    const sa = createSession(db, a.id, "A");
    expect(listSessions(db, b.id)).toEqual([]);
    expect(revokeSession(db, sa.session.id, b.id)).toBe(false);
    expect(findSession(db, sa.token)?.userId).toBe(a.id);
  });

  it("stores only a hash of the token", () => {
    const db = openAccountsDb(":memory:");
    const u = createUser(db, "Quentin", "first passphrase")!;
    const { token } = createSession(db, u.id, "d");
    const rows = db.prepare("SELECT token_hash FROM sessions").all() as Array<{ token_hash: string }>;
    expect(rows[0].token_hash).not.toBe(token);
    expect(rows[0].token_hash).toHaveLength(64);
  });
});

describe("pairing codes", () => {
  let db: ReturnType<typeof openAccountsDb>;
  let userId: string;
  beforeEach(() => {
    db = openAccountsDb(":memory:");
    userId = createUser(db, "Quentin", "first passphrase")!.id;
  });

  it("are single-use", () => {
    const { code } = createPairingCode(db, userId, 0);
    expect(redeemPairingCode(db, code, 1_000)).toBe(userId);
    expect(redeemPairingCode(db, code, 1_000)).toBeNull();
  });

  it("expire after 5 minutes", () => {
    const { code, expiresAt } = createPairingCode(db, userId, 0);
    expect(expiresAt).toBe(PAIRING_TTL_MS);
    expect(redeemPairingCode(db, code, PAIRING_TTL_MS + 1)).toBeNull();
    // …and an expired code is consumed too.
    expect(redeemPairingCode(db, code, 1)).toBeNull();
  });

  it("rejects unknown codes", () => {
    expect(redeemPairingCode(db, "unknown")).toBeNull();
  });
});

describe("login rate limit", () => {
  it("locks out after 5 failures in the window and resets on success", () => {
    const key = "1.2.3.4";
    for (let i = 0; i < 5; i++) recordFailure(key, 1_000 + i);
    expect(isLockedOut(key, 2_000)).toBe(true);
    expect(isLockedOut(key, 1_000 + 11 * 60_000)).toBe(false);
    recordFailure(key, 3_000);
    clearFailures(key);
    expect(isLockedOut(key, 3_001)).toBe(false);
  });
});
