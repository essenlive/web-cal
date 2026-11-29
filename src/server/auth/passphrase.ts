import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const MIN_PASSPHRASE_LENGTH = 10;

const KEY_LENGTH = 32;

/** "scrypt$<salt hex>$<hash hex>" — salted, slow to brute-force; the passphrase itself is never stored. */
export function hashPassphrase(passphrase: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${scryptSync(passphrase, salt, KEY_LENGTH).toString("hex")}`;
}

export function verifyPassphraseHash(passphrase: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(passphrase, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}
