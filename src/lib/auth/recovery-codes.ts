import { randomInt, scrypt as scryptCb, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

export const RECOVERY_CODE_COUNT = 10;
// Crockford-style alphabet: no 0/O, 1/I/L, U, so codes are easy to read aloud.
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const GROUP = 5;

const PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 };

/** One code: two groups of 5 characters (about 49 bits of entropy), e.g. "K4M9X-7QP2A". */
export function generateRecoveryCode(): string {
  let raw = "";
  for (let i = 0; i < GROUP * 2; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return `${raw.slice(0, GROUP)}-${raw.slice(GROUP)}`;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(generateRecoveryCode());
  return [...codes];
}

/** Case, spaces and dashes don't matter when the user types a code back. */
export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isWellFormedRecoveryCode(input: string): boolean {
  const n = normalizeRecoveryCode(input);
  return n.length === GROUP * 2 && [...n].every((c) => ALPHABET.includes(c));
}

/** scrypt with a per-code salt. Format: scrypt$N$r$p$<salt b64>$<hash b64>. */
export async function hashRecoveryCode(code: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(normalizeRecoveryCode(code), salt, PARAMS.keylen, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
    maxmem: 64 * 1024 * 1024,
  });
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyRecoveryCode(code: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(normalizeRecoveryCode(code), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
