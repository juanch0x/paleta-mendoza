import type { AdminAccess } from "./admin-guard";

// Responses for admin requests that are refused. Pages get a short HTML page
// (the admin is used from phones by older people, so the text is large and
// plain); API routes get JSON. Nothing here is ever cached.

/**
 * Why an admin request was refused: the guard's own outcomes, plus an
 * operator on a section only the admin may open, a cross-site write (CSRF)
 * and an unexpected error while checking access.
 */
export type Refusal =
  | Exclude<AdminAccess, { status: "admin" } | { status: "operator" }>
  | { status: "admin-only" }
  | { status: "not-your-tournament" }
  | { status: "not-your-evento" }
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

const MESSAGES: Record<Refusal["status"], { title: string; body: string }> = {
  unauthenticated: {
    title: "Tenés que iniciar sesión",
    body: "Tu sesión terminó o todavía no ingresaste. Volvé a ingresar con tu correo y tu contraseña.",
  },
  forbidden: {
    title: "No tenés acceso",
    body: "Tu cuenta no puede usar el panel de administración.",
  },
  "admin-only": {
    title: "No tenés acceso a esta sección",
    body: "Esta sección es solo para el administrador.",
  },
  // An operator on a tournament that is not assigned to them, that
  // finished, or on an action only the admin does (issue 26).
  "not-your-tournament": {
    title: "No tenés acceso a esto",
    body: "Este torneo no está asignado a vos, ya terminó, o esto lo hace solo el administrador.",
  },
  // The same refusal on an evento (issue 38).
  "not-your-evento": {
    title: "No tenés acceso a esto",
    body: "Este evento no está asignado a vos, ya terminó, o esto lo hace solo el administrador.",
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
  forbidden: 403,
  "admin-only": 403,
  "not-your-tournament": 403,
  "not-your-evento": 403,
  "cross-site": 403,
  // Fail closed: the login is not set up, or checking it failed.
  misconfigured: 503,
  error: 503,
};

/** Where a refusal page sends the user next, when not to the home page. */
const BACK_LINKS: Partial<Record<Refusal["status"], string>> = {
  unauthenticated: '<a href="/ingresar">Ingresar</a>',
  // An operator is signed in and may still use the rest of the panel.
  "admin-only": '<a href="/admin">Volver al panel</a>',
  "not-your-tournament": '<a href="/admin/torneos">Volver a tus torneos</a>',
  "not-your-evento": '<a href="/admin/eventos">Volver a tus eventos</a>',
};

/** Refusals only an operator gets: they are signed in and keep their menu. */
const KEEPS_MENU: ReadonlySet<Refusal["status"]> = new Set([
  "admin-only",
  "not-your-tournament",
  "not-your-evento",
]);

/**
 * An operator's menu, written out: building it (../admin/menu.ts) would load
 * the panel's modules with the middleware, on every public page. A test
 * holds it to `panelNav`.
 */
const OPERATOR_MENU = `<nav aria-label="Panel">
<a href="/admin">Inicio</a>
<a href="/admin/torneos">Torneos</a>
<a href="/admin/eventos">Eventos</a>
<a href="/admin/mas">Más</a>
</nav>`;

/** The refusal for an admin page or API route. */
export function refuseAdminRequest(refusal: Refusal, isApi: boolean): Response {
  const status = STATUS[refusal.status];
  const { title, body } = MESSAGES[refusal.status];
  const headers = ADMIN_HEADERS;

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
nav{display:flex;flex-wrap:wrap;gap:0 1.5rem;margin-top:2rem;padding-top:.5rem;border-top:1px solid #9ca3af}
nav a{display:inline-flex;align-items:center;min-height:48px}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p data-refusal-message>${escapeHtml(body)}</p>
<p>${BACK_LINKS[refusal.status] ?? '<a href="/">Volver al inicio</a>'}</p>
</main>
${KEEPS_MENU.has(refusal.status) ? OPERATOR_MENU : ""}
</body>
</html>`;

  return new Response(html, {
    status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
