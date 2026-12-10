// The "set your password" link the admin sends by WhatsApp. It points at our
// own page (/crear-contrasena), not Better Auth's default
// /api/auth/reset-password/<token> URL, and is built on the origin of
// whoever issued it: the request's origin in the Worker, the target's origin
// in the admin script.

export const SET_PASSWORD_PATH = "/crear-contrasena";

/** `<origin>/crear-contrasena?token=<token>`. */
export function setPasswordLink(origin: string, token: string): string {
  const url = new URL(SET_PASSWORD_PATH, origin);
  url.searchParams.set("token", token);
  return url.toString();
}
