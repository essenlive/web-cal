/**
 * Accounts database: users, their device sessions, pairing codes and invitations.
 * Kept apart from the data databases on purpose: each account's settings, snapshots and feed
 * tokens live in its OWN SQLite file (see users.ts `userDb`), so a missing WHERE clause can never
 * leak one account's data to another. The first account (the owner) keeps the original file.
 */

import Database from "better-sqlite3";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { defaultDbPath, getDb } from "../config/db";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  passphrase_hash TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pairing_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
  code_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_by TEXT NOT NULL
);
`;

export type AccountsDb = ReturnType<typeof openAccountsDb>;

export function openAccountsDb(filePath: string) {
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

export function accountsDbPath(): string {
  return process.env.WEBCAL_ACCOUNTS_DB_PATH ?? path.join(path.dirname(defaultDbPath()), "webcal-accounts.sqlite");
}

/**
 * Before accounts existed the data file held one passphrase and its device sessions. On the first
 * start with an empty accounts database they become the owner account (username "owner") and its
 * sessions, so a deployed instance keeps working and every device stays signed in.
 */
export function migrateLegacyAccounts(accounts: AccountsDb, legacy: ReturnType<typeof getDb>): void {
  if ((accounts.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n > 0) return;
  let hash: string | undefined;
  try {
    hash = (legacy.prepare("SELECT value FROM auth WHERE key = 'passphrase'").get() as { value: string } | undefined)?.value;
  } catch {
    return;
  }
  if (!hash) return;
  const id = randomUUID();
  accounts.transaction(() => {
    accounts.prepare("INSERT INTO users (id, username, passphrase_hash, is_owner, created_at) VALUES (?, 'owner', ?, 1, ?)").run(id, hash, Date.now());
    const rows = legacy.prepare("SELECT id, token_hash, device_name, created_at, last_used_at FROM sessions").all() as Array<{
      id: string; token_hash: string; device_name: string; created_at: number; last_used_at: number;
    }>;
    for (const r of rows) {
      accounts.prepare("INSERT OR IGNORE INTO sessions (id, user_id, token_hash, device_name, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)").run(r.id, id, r.token_hash, r.device_name, r.created_at, r.last_used_at);
    }
  })();
}

let singleton: AccountsDb | undefined;

export function getAccountsDb(): AccountsDb {
  if (!singleton) {
    singleton = openAccountsDb(accountsDbPath());
    migrateLegacyAccounts(singleton, getDb());
  }
  return singleton;
}

export function resetAccountsDbSingleton(): void {
  singleton?.close();
  singleton = undefined;
}
