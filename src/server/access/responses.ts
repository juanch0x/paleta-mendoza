import type { AdminAccess } from "./admin-guard";
import { BASIC_AUTH_REALM } from "./basic-auth";

// Responses for admin requests that are refused. Pages get a short HTML page
// (the admin is used from phones by older people, so the text is large and
// plain); API routes get JSON. Nothing here is ever cached.

type Refusal = Exclude<AdminAccess, { status: "admin" }>;

const ADMIN_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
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
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 503 while the login is not set up (fail closed); 401 otherwise. */
function statusOf(refusal: Refusal): number {
  return refusal.status === "misconfigured" ? 503 : 401;
}

/** The refusal for an admin page or API route. */
export function refuseAdminRequest(refusal: Refusal, isApi: boolean): Response {
  const status = statusOf(refusal);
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
