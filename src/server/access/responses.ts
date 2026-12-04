import type { AdminAccess } from "./admin-guard";

// Responses for admin requests that are refused. Pages get a short HTML page
// (the admin is used from phones by older people, so the text is large and
// plain); API routes get JSON. Nothing here is ever cached.

type Refusal = Exclude<AdminAccess, { status: "admin" }>;

const ADMIN_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
};

const MESSAGES: Record<Refusal["status"], { title: string; body: string }> = {
  unauthenticated: {
    title: "Tenés que iniciar sesión",
    body: "No pudimos verificar tu inicio de sesión. Volvé a entrar desde el enlace del panel de administración.",
  },
  "not-admin": {
    title: "No tenés permiso para entrar",
    body: "Iniciaste sesión, pero este correo no es administrador. Si creés que es un error, pedile acceso al administrador del sitio.",
  },
  "keys-unavailable": {
    title: "No pudimos verificar tu sesión",
    body: "El servicio de inicio de sesión no respondió. Probá de nuevo en unos minutos.",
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

/** 503 when we could not decide (retryable or not set up); 403 otherwise. */
function statusOf(refusal: Refusal): number {
  return refusal.status === "misconfigured" ||
    refusal.status === "keys-unavailable"
    ? 503
    : 403;
}

/** The refusal for an admin page or API route. */
export function refuseAdminRequest(refusal: Refusal, isApi: boolean): Response {
  const status = statusOf(refusal);
  const { title, body } = MESSAGES[refusal.status];
  const email = "email" in refusal ? refusal.email : undefined;
  const headers =
    refusal.status === "keys-unavailable"
      ? { ...ADMIN_HEADERS, "Retry-After": "30" }
      : ADMIN_HEADERS;

  if (isApi) {
    return Response.json(
      { error: title, ...(email && { email }) },
      { status, headers }
    );
  }

  const signedInAs = email
    ? `<p>Sesión iniciada como <strong>${escapeHtml(email)}</strong>.</p>`
    : "";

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
${signedInAs}
<p><a href="/">Volver al inicio</a></p>
</main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
