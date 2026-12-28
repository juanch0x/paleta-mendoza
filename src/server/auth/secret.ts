/** Shorter secrets are treated as unset, so a placeholder never opens the admin. */
export const MIN_AUTH_SECRET_LENGTH = 32;

/** The Worker bindings the login reads. */
export type AuthSecretEnv = {
  /**
   * Signs the session cookie. A Worker secret (`wrangler secret put
   * BETTER_AUTH_SECRET`) or `.dev.vars` locally, never a `var`.
   */
  BETTER_AUTH_SECRET?: unknown;
};

/** `BETTER_AUTH_SECRET`, or `undefined` when it is missing or too short. */
export function readAuthSecret(env: AuthSecretEnv): string | undefined {
  const secret = env.BETTER_AUTH_SECRET;
  if (typeof secret !== "string") return undefined;
  return secret.length >= MIN_AUTH_SECRET_LENGTH ? secret : undefined;
}
