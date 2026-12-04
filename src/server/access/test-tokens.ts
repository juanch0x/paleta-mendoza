import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";

// Test helpers: a locally generated RS256 key pair standing in for the
// Access team keys, so tests never fetch the real certs endpoint.

export const TEST_ISSUER = "https://paleta-test.cloudflareaccess.com";
export const TEST_AUD = "test-aud-tag";
export const TEST_KID = "test-key";

export type TestSigner = {
  keys: JWTVerifyGetKey;
  sign(
    claims?: JWTPayload,
    options?: { expiresIn?: string | number; notBefore?: string | number }
  ): Promise<string>;
};

async function signWith(
  privateKey: CryptoKey,
  claims: JWTPayload,
  options: { expiresIn?: string | number; notBefore?: string | number }
): Promise<string> {
  const jwt = new SignJWT({
    email: "admin@example.com",
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: TEST_KID })
    .setIssuedAt()
    .setIssuer((claims.iss as string | undefined) ?? TEST_ISSUER)
    .setAudience((claims.aud as string | string[] | undefined) ?? [TEST_AUD])
    .setExpirationTime(options.expiresIn ?? "1h");
  if (options.notBefore !== undefined) jwt.setNotBefore(options.notBefore);
  return jwt.sign(privateKey);
}

/** A key pair whose public half is the verification key set. */
export async function createTestSigner(): Promise<TestSigner> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: TEST_KID, alg: "RS256" };
  return {
    keys: createLocalJWKSet({ keys: [jwk] }),
    sign: (claims = {}, options = {}) => signWith(privateKey, claims, options),
  };
}

/** A signer with a different key but the same `kid`: a forged signature. */
export async function createForgerSigner(): Promise<TestSigner["sign"]> {
  const { privateKey } = await generateKeyPair("RS256");
  return (claims = {}, options = {}) => signWith(privateKey, claims, options);
}
