// Error answers of the public routes rendered on demand from D1.

/**
 * An empty 404 from a page: Astro answers it with the (prerendered) 404 page.
 * `Astro.rewrite("/404")` fails instead, since the Worker cannot render a
 * prerendered page.
 */
export function notFoundPage(): Response {
  return new Response(null, { status: 404 });
}

/**
 * An empty 500 from a page whose data could not be read: Astro answers it
 * with src/pages/500.astro, a friendly, uncached page with no error detail.
 */
export function failedPage(): Response {
  return new Response(null, { status: 500 });
}

/**
 * The answer of a data route (JSON, XML) whose data could not be read: a 503
 * that is never cached and carries no error detail.
 */
export function serviceUnavailable(): Response {
  return new Response(
    "Servicio no disponible. Probá de nuevo en unos minutos.",
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": "60",
      },
    }
  );
}
