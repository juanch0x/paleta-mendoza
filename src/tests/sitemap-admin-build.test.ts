import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Checks the built sitemap (dist/client, written by `pnpm build`): no admin
// operator or login URL may be listed. Skips locally when there is no build; with
// REQUIRE_BUILD=1 (CI, after the build) a missing build is a failure.

const CLIENT_DIR = fileURLToPath(new URL("../../dist/client", import.meta.url));
const hasBuild = existsSync(CLIENT_DIR);
const requireBuild = process.env.REQUIRE_BUILD === "1";

describe("sitemap in the build", () => {
  it("has a build to check", () => {
    if (requireBuild) expect(hasBuild, "run `pnpm build` first").toBe(true);
  });

  it.skipIf(!hasBuild)("lists no admin, operator or login URL", () => {
    const sitemaps = readdirSync(CLIENT_DIR).filter(file =>
      /^sitemap.*\.xml$/.test(file)
    );
    expect(sitemaps.length).toBeGreaterThan(0);

    const urls = sitemaps.flatMap(file =>
      [
        ...readFileSync(join(CLIENT_DIR, file), "utf8").matchAll(
          /<loc>([^<]+)<\/loc>/g
        ),
      ].map(match => new URL(match[1]).pathname)
    );
    expect(urls.length).toBeGreaterThan(0);
    expect(
      urls.filter(
        path =>
          /^\/(api\/)?admin(\/|$)/i.test(path) ||
          /^\/(operador|ingresar|crear-contrasena|cerrar-sesion|api\/auth)(\/|$)/i.test(
            path
          )
      )
    ).toEqual([]);
  });
});
