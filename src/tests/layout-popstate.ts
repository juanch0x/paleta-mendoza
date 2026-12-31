import { readFileSync } from "node:fs";

/**
 * Runs Layout.astro's own inline `popstate` script in the test's window: it
 * must be the first listener, as on a page, where it comes before Astro's
 * router.
 */
export function addRouterForwarder() {
  const layout = readFileSync("src/layouts/Layout.astro", "utf8");
  const script = layout
    .slice(0, layout.indexOf("<ClientRouter />"))
    .match(/<script is:inline>([^<]*beforeRouterPopState[^<]*)<\/script>/)?.[1];
  if (!script) throw new Error("no popstate script before <ClientRouter />");
  new Function(script)();
}
