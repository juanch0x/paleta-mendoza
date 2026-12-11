import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Checks the built Worker (dist/server, written by `pnpm build`): Better Auth
// (the create-auth chunk, about 1 MB) is loaded only by the login routes and
// lazily by the middleware, so a public page never evaluates it. Skips
// locally when there is no build; with REQUIRE_BUILD=1 (CI, after the build) a
// missing build is a failure.

const SERVER_DIR = fileURLToPath(new URL("../../dist/server", import.meta.url));
const hasBuild = existsSync(join(SERVER_DIR, "entry.mjs"));
const requireBuild = process.env.REQUIRE_BUILD === "1";

const STATIC_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s(?:[^;]*?\sfrom\s*)?"(\.[^"]+)"/g;

function serverModules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return serverModules(path);
    return entry.name.endsWith(".mjs") ? [path] : [];
  });
}

/** Every module reachable from `start` through static imports only. */
function staticClosure(start: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (!existsSync(file)) return;
    for (const match of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
      const next = resolve(dirname(file), match[1]);
      if (seen.has(next)) continue;
      seen.add(next);
      visit(next);
    }
  };
  visit(start);
  return seen;
}

// The login pages, /api/auth/[...all] (`_..`), the auth modules, and Better
// Auth's own split chunks (`dist`).
const LOGIN_MODULE =
  /\/(ingresar|crear-contrasena|cerrar-sesion|_\.\.|pages|d1|dist|worker|create-auth)_[\w-]+\.mjs$/;

describe("Better Auth in the built Worker", () => {
  it("has a build to check", () => {
    if (requireBuild) expect(hasBuild, "run `pnpm build` first").toBe(true);
  });

  it.skipIf(!hasBuild)(
    "is not statically imported by the entry or the middleware",
    () => {
      for (const start of ["entry.mjs", "virtual_astro_middleware.mjs"]) {
        const reached = [...staticClosure(join(SERVER_DIR, start))].map(file =>
          relative(SERVER_DIR, file)
        );
        expect(
          reached.filter(file => file.includes("create-auth_")),
          start
        ).toEqual([]);
      }
    }
  );

  it.skipIf(!hasBuild)(
    "is not statically imported by the session read the middleware loads on admin requests",
    () => {
      const workerChunks = serverModules(SERVER_DIR).filter(file =>
        /\/worker_[\w-]+\.mjs$/.test(file)
      );
      expect(workerChunks.length).toBeGreaterThan(0);
      for (const chunk of workerChunks) {
        const reached = [...staticClosure(chunk)].map(file =>
          relative(SERVER_DIR, file)
        );
        expect(
          reached.filter(file => file.includes("create-auth_")),
          relative(SERVER_DIR, chunk)
        ).toEqual([]);
      }
    }
  );

  it.skipIf(!hasBuild)(
    "is statically imported only by login modules, never by a public page",
    () => {
      const importers = serverModules(SERVER_DIR)
        .filter(file =>
          [...staticClosure(file)].some(reached =>
            reached.includes("create-auth_")
          )
        )
        .map(file => relative(SERVER_DIR, file));

      expect(importers.length).toBeGreaterThan(0);
      expect(importers.filter(file => !LOGIN_MODULE.test(`/${file}`))).toEqual(
        []
      );
    }
  );
});
