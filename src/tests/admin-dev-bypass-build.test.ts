import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Checks the built Worker (dist/server, written by `pnpm build`), not the
// source: the dev bypass is only safe because `astro build` compiles
// `import.meta.env.DEV` to `false` at the one place that feeds the guard.
// If that ever stops being true (a config change, a refactor that reads the
// flag at runtime), this fails.
//
// Locally it skips when dist/server is absent. CI runs it after the build
// with REQUIRE_BUILD=1, where a missing build is a failure.

const SERVER_DIR = fileURLToPath(new URL("../../dist/server", import.meta.url));
const hasBuild = existsSync(SERVER_DIR);
const requireBuild = process.env.REQUIRE_BUILD === "1";

function serverModules(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(file => /\.(m?js)$/.test(file))
    .map(file => join(dir, file));
}

/** Every `isDev: <value>` in the code, comments included. */
function isDevValues(code: string): string[] {
  return [...code.matchAll(/\bisDev:\s*([^,\n}]+)/g)].map(match =>
    match[1].trim()
  );
}

describe("dev bypass in the built Worker", () => {
  it("has a build to check", () => {
    if (requireBuild) expect(hasBuild, "run `pnpm build` first").toBe(true);
  });

  describe.skipIf(!hasBuild)(
    hasBuild
      ? "dist/server"
      : "dist/server (skipped: no build; run `pnpm build` to check it)",
    () => {
      const modules = hasBuild
        ? serverModules(SERVER_DIR).map(file => ({
            file,
            code: readFileSync(file, "utf8"),
          }))
        : [];
      const guarded = modules.filter(({ code }) =>
        code.includes("ADMIN_DEV_BYPASS_EMAIL")
      );
      // The guard may be bundled into its own chunk (when public code also
      // imports `adminRouteKind`), so the call can live in another module.
      const callers = modules.filter(({ code }) =>
        code.includes("resolveAdminAccess(")
      );

      it("bundles the admin guard (otherwise this check proves nothing)", () => {
        expect(guarded.length).toBeGreaterThan(0);
      });

      it("calls the guard with isDev compiled to false", () => {
        const calls = callers.flatMap(({ code }) =>
          [...code.matchAll(/resolveAdminAccess\(\{([\s\S]*?)\}\)/g)].map(
            match => isDevValues(match[1])
          )
        );

        expect(calls.length).toBeGreaterThan(0);
        for (const values of calls) {
          expect(values).toHaveLength(1);
          expect(["false", "!1"]).toContain(values[0]);
        }
      });

      it("never passes a non-false isDev anywhere in the guard's bundle", () => {
        for (const { file, code } of new Set([...guarded, ...callers])) {
          for (const value of isDevValues(code)) {
            expect(["false", "!1"], file).toContain(value);
          }
        }
      });
    }
  );
});
