import {
  createRemoteJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";

// Validates the Cloudflare Access application token (JWT), following
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
// Access signs with RS256 and rotates keys about every six weeks, so keys are
// fetched from the team's certs endpoint and matched by `kid`, never pinned.

/** Request header in which Access forwards the application token. */
export const ACCESS_JWT_HEADER = "Cf-Access-Jwt-Assertion";

/** Where to validate tokens: the Zero Trust team and the accepted AUD tags. */
export type AccessConfig = {
  /** Issuer, such as `https://my-team.cloudflareaccess.com`. */
  issuer: string;
  /** AUD tags of the Access applications that protect this deployment. */
  audiences: string[];
};

/** The Worker variables this module reads (set in wrangler.jsonc `vars`). */
export type AccessEnv = {
  ACCESS_TEAM_DOMAIN?: unknown;
  ACCESS_AUD?: unknown;
};

const TEAM_DOMAIN = /^(?:https:\/\/)?([a-z0-9-]+)\.cloudflareaccess\.com\/?$/i;

/**
 * Reads the Access configuration from the Worker variables, or `undefined`
 * when it is missing or malformed (callers must then refuse every request).
 *
 * `ACCESS_TEAM_DOMAIN` accepts `my-team.cloudflareaccess.com` with or without
 * `https://`. `ACCESS_AUD` is one AUD tag or several separated by commas.
 */
export function readAccessConfig(env: AccessEnv): AccessConfig | undefined {
  const teamDomain =
    typeof env.ACCESS_TEAM_DOMAIN === "string"
      ? env.ACCESS_TEAM_DOMAIN.trim()
      : "";
  const aud = typeof env.ACCESS_AUD === "string" ? env.ACCESS_AUD : "";

  const team = TEAM_DOMAIN.exec(teamDomain)?.[1];
  const audiences = aud
    .split(",")
    .map(tag => tag.trim())
    .filter(Boolean);

  if (!team || audiences.length === 0) return undefined;
  return {
    issuer: `https://${team.toLowerCase()}.cloudflareaccess.com`,
    audiences,
  };
}

const remoteKeySets = new Map<string, JWTVerifyGetKey>();

/** The team's public keys, cached per isolate (jose also caches the fetch). */
export function accessKeySet(config: AccessConfig): JWTVerifyGetKey {
  let keys = remoteKeySets.get(config.issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${config.issuer}/cdn-cgi/access/certs`));
    remoteKeySets.set(config.issuer, keys);
  }
  return keys;
}

export type AccessIdentity = { email: string };

export type AccessVerification =
  | { ok: true; identity: AccessIdentity }
  | {
      ok: false;
      reason:
        | "missing-token"
        | "invalid-token"
        | "no-email"
        | "keys-unavailable";
    };

/** Reads the token from the header Access sets. The cookie is not accepted. */
export function readAccessToken(request: Request): string | undefined {
  return request.headers.get(ACCESS_JWT_HEADER)?.trim() || undefined;
}

/**
 * Verifies an Access token: RS256 signature against the team keys, `iss`
 * equal to the team domain, `aud` containing one of the configured tags, and
 * `exp`/`nbf` (with jose's default of no clock tolerance). Returns the
 * signed-in email, lowercased.
 */
export async function verifyAccessToken(
  token: string | undefined,
  config: AccessConfig,
  keys: JWTVerifyGetKey
): Promise<AccessVerification> {
  if (!token) return { ok: false, reason: "missing-token" };

  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["RS256"],
      issuer: config.issuer,
      audience: config.audiences,
      requiredClaims: ["exp", "iat"],
    });

    // Service tokens carry `common_name` and no email; they are not admins.
    const email = typeof payload.email === "string" ? payload.email.trim() : "";
    if (!email) return { ok: false, reason: "no-email" };

    return { ok: true, identity: { email: email.toLowerCase() } };
  } catch (error) {
    // The certs endpoint was unreachable or returned no usable keys.
    if (
      error instanceof joseErrors.JWKSTimeout ||
      error instanceof joseErrors.JWKSInvalid
    ) {
      return { ok: false, reason: "keys-unavailable" };
    }
    return { ok: false, reason: "invalid-token" };
  }
}
