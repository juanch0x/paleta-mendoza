import type { AdminAccess } from "./admin-guard";
import { BASIC_AUTH_REALM } from "./basic-auth";

// Responses for admin requests that are refused. Pages get a short HTML page
// (the admin is used from phones by older people, so the text is large and
// plain); API routes get JSON. Nothing here is ever cached.

/**
 * Why an admin request was refused: the guard's own outcomes, plus a
 * cross-site write (CSRF) and an unexpected error while checking access.
 */
export type Refusal =
  | Exclude<AdminAccess, { status: "admin" }>
  | { status: "cross-site" }
  | { status: "error" };

/**
 * Headers on every admin response, admitted or refused: never cached or
 * indexed, never framed (clickjacking), no MIME sniffing, and no Referer
 * leaking admin URLs to other sites.
 */
export const ADMIN_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/**
 * Makes the browser show its login prompt (RFC 7617). Sent with every 401,
 * so a wrong email or password simply asks again.
 */
export const WWW_AUTHENTICATE = `Basic realm="${BASIC_AUTH_REALM}", charset="UTF-8"`;

const MESSAGES: Record<Refusal["status"], { title: string; body: string }> = {
  unauthenticated: {
    title: "Tenés que iniciar sesión",
    body: "El correo o la contraseña no son correctos, o ese correo no es administrador. Recargá la página para volver a intentarlo.",
  },
  misconfigured: {
    title: "El panel no está disponible",
    body: "El inicio de sesión del panel todavía no está configurado.",
  },
  "cross-site": {
    title: "Pedido rechazado",
    body: "Este pedido no salió del panel de administración. Volvé a abrir el panel y probá de nuevo.",
  },
  error: {
    title: "El panel no está disponible",
    body: "No pudimos verificar tu acceso. Probá de nuevo en unos minutos.",
  },
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const STATUS: Record<Refusal["status"], number> = {
  unauthenticated: 401,
  "cross-site": 403,
  // Fail closed: the login is not set up, or checking it failed.
  misconfigured: 503,
  error: 503,
};

/** The refusal for an admin page or API route. */
export function refuseAdminRequest(refusal: Refusal, isApi: boolean): Response {
  const status = STATUS[refusal.status];
  const { title, body } = MESSAGES[refusal.status];
  const headers: Record<string, string> =
    status === 401
      ? { ...ADMIN_HEADERS, "WWW-Authenticate": WWW_AUTHENTICATE }
      : ADMIN_HEADERS;

  if (isApi) {
    return Response.json({ error: title }, { status, headers });
  }

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} | Paleta Mendoza</title>
<style>
body{font-family:system-ui,sans-serif;font-size:1.25rem;line-height:1.5;max-width:36rem;margin:3rem auto;padding:0 1.25rem;color:#1f2937}
h1{font-size:1.75rem}
a{color:#1d4ed8}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(body)}</p>
<p><a href="/">Volver al inicio</a></p>
</main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
