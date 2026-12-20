import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defaultDbPath, getDb, openDb, type SqliteDb } from "../config/db";
import { hashPassphrase, verifyPassphraseHash } from "../auth/passphrase";
import type { AccountsDb } from "./db";

export interface User {
  id: string;
  username: string;
  isOwner: boolean;
  createdAt: number;
}

/** An invitation is single-use and open for a week. */
export const INVITATION_TTL_MS = 7 * 24 * 3600_000;
export const MIN_USERNAME_LENGTH = 2;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

interface UserRow {
  id: string;
  username: string;
  passphrase_hash: string;
  is_owner: number;
  created_at: number;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  isOwner: r.is_owner === 1,
  createdAt: r.created_at,
});

export function normalizeUsername(input: string): string {
  return input.trim().slice(0, 40);
}

export function countUsers(db: AccountsDb): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
}

export function listUsers(db: AccountsDb): User[] {
  return (db.prepare("SELECT * FROM users ORDER BY created_at, username").all() as UserRow[]).map(
    toUser,
  );
}

export function getUser(db: AccountsDb, id: string): User | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  return row ? toUser(row) : null;
}

export function getOwner(db: AccountsDb): User | null {
  const row = db.prepare("SELECT * FROM users WHERE is_owner = 1").get() as UserRow | undefined;
  return row ? toUser(row) : null;
}

/** Null when the username is taken. The very first account becomes the owner. */
export function createUser(
  db: AccountsDb,
  username: string,
  passphrase: string,
  now = Date.now(),
): User | null {
  const name = normalizeUsername(username);
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(name)) return null;
  const id = randomUUID();
  const isOwner = countUsers(db) === 0;
  db.prepare(
    "INSERT INTO users (id, username, passphrase_hash, is_owner, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(id, name, hashPassphrase(passphrase), isOwner ? 1 : 0, now);
  return { id, username: name, isOwner, createdAt: now };
}

export function setUserPassphrase(db: AccountsDb, id: string, passphrase: string): void {
  db.prepare("UPDATE users SET passphrase_hash = ? WHERE id = ?").run(
    hashPassphrase(passphrase),
    id,
  );
}

/**
 * The user a login names. An omitted username is accepted when there is exactly one account
 * (a single-user instance behaves as it always did).
 */
export function findLoginUser(
  db: AccountsDb,
  username: string,
): (User & { passphraseHash: string }) | null {
  const name = normalizeUsername(username);
  const rows = name
    ? (db.prepare("SELECT * FROM users WHERE username = ?").all(name) as UserRow[])
    : (db.prepare("SELECT * FROM users").all() as UserRow[]);
  if (rows.length !== 1) return null;
  return { ...toUser(rows[0]), passphraseHash: rows[0].passphrase_hash };
}

export function checkUserPassphrase(user: { passphraseHash: string }, passphrase: string): boolean {
  return verifyPassphraseHash(passphrase, user.passphraseHash);
}

// ── Invitations ───────────────────────────────────────────────────────────────

export function createInvitation(
  db: AccountsDb,
  createdBy: string,
  now = Date.now(),
): { code: string; expiresAt: number } {
  db.prepare("DELETE FROM invitations WHERE expires_at < ?").run(now);
  const code = randomBytes(24).toString("base64url");
  const expiresAt = now + INVITATION_TTL_MS;
  db.prepare("INSERT INTO invitations (code_hash, expires_at, created_by) VALUES (?, ?, ?)").run(
    sha256(code),
    expiresAt,
    createdBy,
  );
  return { code, expiresAt };
}

/** Consumes an invitation (single use). False if unknown, used or expired. */
export function redeemInvitation(db: AccountsDb, code: string, now = Date.now()): boolean {
  const row = db
    .prepare("SELECT expires_at FROM invitations WHERE code_hash = ?")
    .get(sha256(code)) as { expires_at: number } | undefined;
  if (!row) return false;
  db.prepare("DELETE FROM invitations WHERE code_hash = ?").run(sha256(code));
  return row.expires_at >= now;
}

// ── Per-account data databases ────────────────────────────────────────────────

function usersDir(): string {
  return process.env.WEBCAL_USERS_DIR ?? path.join(path.dirname(defaultDbPath()), "webcal-users");
}

const userDbs = new Map<string, SqliteDb>();

/**
 * The data database of an account. The owner keeps the original file (nothing to migrate);
 * every other account has a file of its own, which is what keeps their data apart.
 */
export function userDb(user: Pick<User, "id" | "isOwner">): SqliteDb {
  if (user.isOwner) return getDb();
  let db = userDbs.get(user.id);
  if (!db) {
    fs.mkdirSync(usersDir(), { recursive: true });
    db = openDb(path.join(usersDir(), `${user.id}.sqlite`));
    userDbs.set(user.id, db);
  }
  return db;
}

/** Deletes a non-owner account, its sessions and its data file. */
export function deleteUser(db: AccountsDb, user: User): boolean {
  if (user.isOwner) return false;
  userDbs.get(user.id)?.close();
  userDbs.delete(user.id);
  for (const suffix of ["", "-wal", "-shm"])
    fs.rmSync(path.join(usersDir(), `${user.id}.sqlite${suffix}`), { force: true });
  return db.prepare("DELETE FROM users WHERE id = ?").run(user.id).changes > 0;
}

export function resetUserDbs(): void {
  for (const db of userDbs.values()) db.close();
  userDbs.clear();
}
