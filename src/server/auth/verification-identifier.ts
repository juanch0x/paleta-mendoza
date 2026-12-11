// How Better Auth stores verification identifiers (set-password tokens):
// `<prefix>:<SHA-256 of the rest, base64url>`. A database leak then yields no
// usable link. The prefix (for example `reset-password:`) stays readable, so
// ./accounts.ts can still revoke a user's links by prefix. Better Auth hashes
// the identifier the same way on every write and lookup, so the raw token
// only ever lives in the link.

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function hashVerificationIdentifier(
  identifier: string
): Promise<string> {
  const split = identifier.indexOf(":");
  const prefix = split === -1 ? "" : identifier.slice(0, split + 1);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(identifier.slice(prefix.length))
  );
  return `${prefix}${base64Url(new Uint8Array(digest))}`;
}
