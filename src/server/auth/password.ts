// Password hashing for Better Auth (`emailAndPassword.password`): PBKDF2 with
// SHA-256 on WebCrypto, in place of Better Auth's default scrypt, which costs
// too much CPU for the Workers Free plan's 10 ms per request
// (docs/adr/0001-replace-sheets-with-d1.md, "Accounts and roles").
//
// A stored hash carries its own parameters:
//
//   pbkdf2-sha256$<iterations>$<salt, base64>$<key, base64>
//
// so the iteration count can change later without breaking older hashes:
// each hash is verified with the count it was made with.

const ALGORITHM = "pbkdf2-sha256";

/**
 * Iterations for new hashes: 10,000, the NIST SP 800-63B floor (owner,
 * 2026-12-10). On Cloudflare's edge PBKDF2 costs about 0.18 ms per 1,000
 * iterations (60,000 measured 10.5-11.7 ms), so anything near OWASP's 600,000
 * cannot fit the Workers Free plan's 10 ms of CPU per request. With 3-4
 * accounts and a low-value target the owner accepted the floor
 * (docs/adr/0001-replace-sheets-with-d1.md). Never go below 10,000, and keep
 * it at or under 100,000 (the PBKDF2 cap reported for Cloudflare's WebCrypto).
 * Hashes made with another count (60,000 before this change) still verify.
 */
export const PBKDF2_ITERATIONS = 10_000;

const SALT_BYTES = 16;
const KEY_BITS = 256;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
  try {
    return Uint8Array.from(atob(value), char => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  bits: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    bits
  );
  return new Uint8Array(derived);
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(
  password: string,
  options: { iterations?: number } = {}
): Promise<string> {
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveKey(password, salt, iterations, KEY_BITS);
  return `${ALGORITHM}$${iterations}$${toBase64(salt)}$${toBase64(key)}`;
}

/** Compares in time that depends only on the length, not on where bytes differ. */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

type ParsedHash = { iterations: number; salt: Uint8Array; key: Uint8Array };

function parseHash(hash: string): ParsedHash | undefined {
  const parts = hash.split("$");
  if (parts.length !== 4 || parts[0] !== ALGORITHM) return undefined;
  if (!/^[1-9][0-9]*$/.test(parts[1])) return undefined;
  const iterations = Number(parts[1]);
  const salt = fromBase64(parts[2]);
  const key = fromBase64(parts[3]);
  if (!Number.isSafeInteger(iterations) || !salt || !key || key.length === 0) {
    return undefined;
  }
  return { iterations, salt, key };
}

/**
 * Whether the password matches the stored hash. A hash in any other format
 * (scrypt, a different algorithm, a damaged value) never matches, and never
 * throws.
 */
export async function verifyPassword({
  hash,
  password,
}: {
  hash: string;
  password: string;
}): Promise<boolean> {
  const parsed = parseHash(hash);
  if (!parsed) return false;
  const derived = await deriveKey(
    password,
    parsed.salt,
    parsed.iterations,
    parsed.key.length * 8
  );
  return constantTimeEqual(derived, parsed.key);
}
