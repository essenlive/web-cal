/**
 * Local lock: a password that encrypts everything the stores persist, so the localStorage of a
 * lost or shared device reveals neither calendar URLs, CalDAV passwords nor the server session.
 *
 * - The key comes from the password (PBKDF2-SHA-256, per-device salt) and lives in memory only;
 *   optionally also in sessionStorage so a reload of the same tab doesn't ask again.
 * - Only the salt and a check value are stored in clear (`overcal:lock`). No password, no recovery:
 *   the way out is an export, a P2P sync from another device, or wiping this one.
 * - While the lock is on and no key is in memory, writes are dropped: a store hydrating from nothing
 *   must never overwrite the encrypted data with defaults.
 */

export const LOCK_META_KEY = "overcal:lock";
export const LOCK_SESSION_KEY = "overcal:lock-key";
const PREFIX = "enc:v1:";
export const MIN_LOCK_PASSWORD_LENGTH = 8;
const CHECK_VALUE = "overcal-lock-ok";

/** Every localStorage key the lock covers. Keep in step with the stores' persist names. */
export const LOCKED_KEYS = [
  "overcal:connections",
  "overcal:event-types",
  "overcal:rules",
  "overcal:presets",
  "overcal:ui",
  "overcal:themes",
  "overcal:onboarding",
  "overcal:server",
  "overcal:server-settings-meta",
] as const;
const EVENT_CACHE_KEY = "overcal:event-cache";

interface LockMeta {
  v: 1;
  salt: string;
  iterations: number;
  check: string;
}

let key: CryptoKey | null = null;
/** Per-key write chain: encryption is async, so two quick writes must not land out of order. */
const chains = new Map<string, Promise<void>>();

// Production cost; tests lower it through `setIterationsForTests`.
let iterations = 600_000;
export function setIterationsForTests(n: number): void {
  iterations = n;
}

const hasStorage = () => typeof window !== "undefined" && typeof localStorage !== "undefined";

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function readMeta(): LockMeta | null {
  if (!hasStorage()) return null;
  try {
    const raw = localStorage.getItem(LOCK_META_KEY);
    return raw ? (JSON.parse(raw) as LockMeta) : null;
  } catch {
    return null;
  }
}

export const isLockEnabled = (): boolean => readMeta() !== null;
export const isUnlocked = (): boolean => key !== null;

async function deriveKey(password: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: iter, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

export async function encryptString(k: CryptoKey, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return PREFIX + toB64(out);
}

export async function decryptString(k: CryptoKey, stored: string): Promise<string> {
  const bytes = fromB64(stored.slice(PREFIX.length));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, k, bytes.slice(12));
  return new TextDecoder().decode(plain);
}

async function checkKey(k: CryptoKey, meta: LockMeta): Promise<boolean> {
  try {
    return (await decryptString(k, meta.check)) === CHECK_VALUE;
  } catch {
    return false;
  }
}

async function rewriteAll(transform: (raw: string) => Promise<string | null>): Promise<void> {
  for (const name of LOCKED_KEYS) {
    const raw = localStorage.getItem(name);
    if (raw === null) continue;
    const next = await transform(raw);
    if (next !== null) localStorage.setItem(name, next);
  }
}

function remember(k: CryptoKey | null): Promise<void> {
  if (typeof sessionStorage === "undefined") return Promise.resolve();
  try {
    if (!k) sessionStorage.removeItem(LOCK_SESSION_KEY);
    else return crypto.subtle.exportKey("raw", k).then((raw) => sessionStorage.setItem(LOCK_SESSION_KEY, toB64(new Uint8Array(raw))));
  } catch {
    /* private mode: the lock still works, it just asks again after a reload */
  }
  return Promise.resolve();
}

/** Turns the lock on and encrypts what is stored. The caller has already checked the password length. */
export async function enableLock(password: string, rememberInTab = true): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const k = await deriveKey(password, salt, iterations);
  const meta: LockMeta = { v: 1, salt: toB64(salt), iterations, check: await encryptString(k, CHECK_VALUE) };
  key = k;
  await rewriteAll(async (raw) => (raw.startsWith(PREFIX) ? null : encryptString(k, raw)));
  localStorage.setItem(LOCK_META_KEY, JSON.stringify(meta));
  // A cache of event titles would leak what the lock hides; it is rebuilt from the sources.
  localStorage.removeItem(EVENT_CACHE_KEY);
  if (rememberInTab) await remember(k);
}

/** Tries a password. True and the key is in memory on success. */
export async function unlock(password: string, rememberInTab = true): Promise<boolean> {
  const meta = readMeta();
  if (!meta) return true;
  const k = await deriveKey(password, fromB64(meta.salt), meta.iterations);
  if (!(await checkKey(k, meta))) return false;
  key = k;
  if (rememberInTab) await remember(k);
  return true;
}

/** Reload of a tab that was unlocked with "rester déverrouillé". */
export async function resumeFromTab(): Promise<boolean> {
  const meta = readMeta();
  if (!meta) return true;
  try {
    const raw = sessionStorage.getItem(LOCK_SESSION_KEY);
    if (!raw) return false;
    const k = await crypto.subtle.importKey("raw", fromB64(raw) as BufferSource, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
    if (!(await checkKey(k, meta))) return false;
    key = k;
    return true;
  } catch {
    return false;
  }
}

/** Forgets the key; the caller reloads so stores drop their in-memory data. */
export function lockNow(): void {
  key = null;
  if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(LOCK_SESSION_KEY);
}

async function verified(password: string): Promise<{ meta: LockMeta; k: CryptoKey } | null> {
  const meta = readMeta();
  if (!meta) return null;
  const k = await deriveKey(password, fromB64(meta.salt), meta.iterations);
  return (await checkKey(k, meta)) ? { meta, k } : null;
}

/** Turns the lock off (decrypts everything back to plain). False when the password is wrong. */
export async function disableLock(password: string): Promise<boolean> {
  const ok = await verified(password);
  if (!ok) return false;
  await rewriteAll(async (raw) => (raw.startsWith(PREFIX) ? decryptString(ok.k, raw) : null));
  localStorage.removeItem(LOCK_META_KEY);
  key = null;
  await remember(null);
  return true;
}

/** Re-encrypts everything under a new password. False when the current one is wrong. */
export async function changeLockPassword(current: string, next: string): Promise<boolean> {
  const ok = await verified(current);
  if (!ok) return false;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nk = await deriveKey(next, salt, iterations);
  await rewriteAll(async (raw) => encryptString(nk, raw.startsWith(PREFIX) ? await decryptString(ok.k, raw) : raw));
  const meta: LockMeta = { v: 1, salt: toB64(salt), iterations, check: await encryptString(nk, CHECK_VALUE) };
  localStorage.setItem(LOCK_META_KEY, JSON.stringify(meta));
  key = nk;
  await remember(nk);
  return true;
}

/** Forgotten password: erases this device's settings and the lock. Nothing is recoverable. */
export function wipeDevice(): void {
  for (const name of [...LOCKED_KEYS, EVENT_CACHE_KEY, LOCK_META_KEY, "overcal:settings-updated-at"]) localStorage.removeItem(name);
  lockNow();
}

/** `StateStorage`-shaped access used by the stores: transparent when the lock is off. */
export const lockAwareStorage = {
  getItem(name: string): string | null | Promise<string | null> {
    if (!hasStorage()) return null;
    const raw = localStorage.getItem(name);
    if (raw === null || !raw.startsWith(PREFIX)) return raw;
    if (!key) return null;
    return decryptString(key, raw).catch(() => null);
  },
  setItem(name: string, value: string): void | Promise<void> {
    if (!hasStorage()) return;
    if (!isLockEnabled()) return localStorage.setItem(name, value);
    const k = key;
    if (!k) return; // locked: never overwrite encrypted data with defaults
    const prev = chains.get(name) ?? Promise.resolve();
    const next = prev.then(async () => localStorage.setItem(name, await encryptString(k, value))).catch(() => {});
    chains.set(name, next);
    return next;
  },
  removeItem(name: string): void {
    if (hasStorage()) localStorage.removeItem(name);
  },
};
