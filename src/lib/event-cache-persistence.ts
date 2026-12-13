/**
 * Snapshot-to-IndexedDB layer around the in-memory event cache (event-cache.ts):
 * lets a fresh page load seed its cache from the last session's data instead of
 * starting from zero, so the first paint after a reload can be optimistic — the
 * existing stale-while-revalidate path in DataProviderContext then does the rest
 * (publish the seeded data immediately, quietly refetch in the background).
 *
 * IndexedDB rather than localStorage: async (doesn't block the main thread on a
 * large snapshot) and has a much higher practical quota, so a long session's
 * cache isn't fighting the app's other persisted stores for the same ~5-10MB.
 *
 * Deliberately NOT a Zustand `persist()` store: the live cache stays a plain
 * imperative `Map` (DataProviderContext's `cacheRef`) updated on every fetch —
 * wrapping that in reactive store state would mean either a `setState` per fetch
 * or an equivalent manual-flush wrapper, so a hand-rolled read/write here is the
 * smaller, more direct piece of code either way.
 */

import { isLockEnabled } from "./lock/lock";
import { clampEntryToWindow, type ConnectionCacheEntry, type DateRange } from "./event-cache";

const DB_NAME = "web-cal";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const CACHE_KEY = "event-cache:v2";
/** Where the pre-IndexedDB (localStorage) snapshot used to live — read once for migration,
 *  then removed, so an upgrading user doesn't lose their warm cache. */
const LEGACY_LOCALSTORAGE_KEY = "overcal:event-cache:v2";
/** Insurance against a pathological feed (heavy recurrence expansion) growing unbounded.
 *  IndexedDB's quota is far larger than localStorage's — this is a sanity ceiling, not a
 *  tight budget. */
const MAX_BYTES = 20 * 1024 * 1024;

function indexedDbAvailable(): boolean {
  return typeof window !== "undefined" && "indexedDB" in window;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet(key: string): Promise<string | undefined> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function readPersistedCache(): Promise<Map<string, ConnectionCacheEntry> | null> {
  if (!indexedDbAvailable() || isLockEnabled()) return null;
  try {
    let raw = await idbGet(CACHE_KEY);
    if (!raw) {
      const legacy = typeof localStorage !== "undefined" ? localStorage.getItem(LEGACY_LOCALSTORAGE_KEY) : null;
      if (!legacy) return null;
      raw = legacy;
      // Carry the old snapshot over once, then drop it — best-effort, a failed migration
      // just means the next write re-seeds IndexedDB from scratch instead.
      await idbSet(CACHE_KEY, legacy).catch(() => {});
      try {
        localStorage.removeItem(LEGACY_LOCALSTORAGE_KEY);
      } catch {
        // non-fatal
      }
    }
    const parsed = JSON.parse(raw) as Record<string, ConnectionCacheEntry>;
    return new Map(Object.entries(parsed));
  } catch {
    return null;
  }
}

/** Clamps every entry to `windowRange` before serializing, so persisted size stays
 *  bounded regardless of how much a long session accumulated in the live cache. */
export async function writePersistedCache(cache: Map<string, ConnectionCacheEntry>, windowRange: DateRange): Promise<void> {
  if (!indexedDbAvailable() || isLockEnabled()) return; // event titles must not sit in clear next to a lock
  try {
    const clamped: Record<string, ConnectionCacheEntry> = {};
    for (const [id, entry] of cache) clamped[id] = clampEntryToWindow(entry, windowRange);
    const json = JSON.stringify(clamped);
    if (json.length > MAX_BYTES) return;
    await idbSet(CACHE_KEY, json);
  } catch {
    // Quota exceeded, serialization failure, or storage unavailable — non-fatal,
    // the next successful write (or a fresh fetch) supersedes it either way.
  }
}
