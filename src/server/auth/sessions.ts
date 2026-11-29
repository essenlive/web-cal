import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { AccountsDb } from "../accounts/db";

export const SESSION_COOKIE = "overcal_session";
/** A pairing code (QR / P2P link) is single-use and short-lived. */
export const PAIRING_TTL_MS = 5 * 60_000;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export interface DeviceSession {
  id: string;
  userId: string;
  deviceName: string;
  createdAt: number;
  lastUsedAt: number;
}

interface SessionRow {
  id: string;
  user_id: string;
  device_name: string;
  created_at: number;
  last_used_at: number;
}

const toSession = (r: SessionRow): DeviceSession => ({ id: r.id, userId: r.user_id, deviceName: r.device_name, createdAt: r.created_at, lastUsedAt: r.last_used_at });

/** Sessions never expire: they last until revoked. Only a hash of the token is stored. */
export function createSession(db: AccountsDb, userId: string, deviceName: string, now = Date.now()): { token: string; session: DeviceSession } {
  const token = randomBytes(32).toString("base64url");
  const session: DeviceSession = { id: randomUUID(), userId, deviceName: deviceName.trim().slice(0, 60) || "Appareil", createdAt: now, lastUsedAt: now };
  db.prepare("INSERT INTO sessions (id, user_id, token_hash, device_name, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)").run(session.id, userId, sha256(token), session.deviceName, now, now);
  return { token, session };
}

export function findSession(db: AccountsDb, token: string, now = Date.now()): DeviceSession | null {
  const row = db.prepare("SELECT id, user_id, device_name, created_at, last_used_at FROM sessions WHERE token_hash = ?").get(sha256(token)) as SessionRow | undefined;
  if (!row) return null;
  // Touch at most once a minute so a burst of requests doesn't write on each one.
  const stale = now - row.last_used_at > 60_000;
  if (stale) db.prepare("UPDATE sessions SET last_used_at = ? WHERE id = ?").run(now, row.id);
  return toSession({ ...row, last_used_at: stale ? now : row.last_used_at });
}

export function listSessions(db: AccountsDb, userId: string): DeviceSession[] {
  return (db.prepare("SELECT id, user_id, device_name, created_at, last_used_at FROM sessions WHERE user_id = ? ORDER BY created_at").all(userId) as SessionRow[]).map(toSession);
}

/** Revokes one of `userId`'s sessions; another account's session id is simply unknown. */
export function revokeSession(db: AccountsDb, id: string, userId: string): boolean {
  return db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").run(id, userId).changes > 0;
}

/** A one-time code to pair another device of the same account (QR code or P2P link). Returns the plain code once. */
export function createPairingCode(db: AccountsDb, userId: string, now = Date.now()): { code: string; expiresAt: number } {
  db.prepare("DELETE FROM pairing_codes WHERE expires_at < ?").run(now);
  const code = randomBytes(24).toString("base64url");
  const expiresAt = now + PAIRING_TTL_MS;
  db.prepare("INSERT INTO pairing_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(code), userId, expiresAt);
  return { code, expiresAt };
}

/** Consumes the code (single use) and returns the account it pairs to. Null if unknown, already used or expired. */
export function redeemPairingCode(db: AccountsDb, code: string, now = Date.now()): string | null {
  const row = db.prepare("SELECT user_id, expires_at FROM pairing_codes WHERE code_hash = ?").get(sha256(code)) as { user_id: string; expires_at: number } | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM pairing_codes WHERE code_hash = ?").run(sha256(code));
  return row.expires_at >= now ? row.user_id : null;
}
