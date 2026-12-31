import { readdirSync, readFileSync } from "node:fs";
import { parse, type ParseError } from "jsonc-parser";
import { describe, expect, it } from "vitest";

// Admin requests must always reach the Worker's admin guard
// (src/middleware.ts), never a static asset.

type AssetsConfig = { run_worker_first?: boolean | string[] };

function readAssetsConfig(): AssetsConfig {
  const errors: ParseError[] = [];
  const text = readFileSync(
    new URL("../../wrangler.jsonc", import.meta.url),
    "utf8"
  );
  const config = parse(text, errors, { allowTrailingComma: true }) as {
    assets?: AssetsConfig;
  };
  expect(errors).toEqual([]);
  return config.assets ?? {};
}

/** Every file under a directory, as paths relative to it with `/`. */
function listFiles(dir: URL): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const parent = entry.parentPath.slice(decodeURI(dir.pathname).length);
      return [parent, entry.name].filter(Boolean).join("/");
    });
}

/** Whether a public/ file would be served at or under an admin path. */
function isAdminAssetPath(relativePath: string): boolean {
  const segments = relativePath
    .toLowerCase()
    .split("/")
    // `admin.html` or `admin/index.html` can be served at `/admin`.
    .map(segment => segment.replace(/\..*$/, ""));
  return (
    segments[0] === "admin" ||
    (segments[0] === "api" && segments[1] === "admin")
  );
}

describe("admin requests reach the Worker before static assets", () => {
  it("runs the Worker first for /admin, /admin/*, /api/admin and /api/admin/*", () => {
    const { run_worker_first: runWorkerFirst } = readAssetsConfig();

    if (runWorkerFirst === true) return;
    if (!Array.isArray(runWorkerFirst)) {
      expect.fail("assets.run_worker_first must list the admin paths");
    }
    expect(runWorkerFirst).toEqual(
      expect.arrayContaining([
        "/admin",
        "/admin/*",
        "/api/admin",
        "/api/admin/*",
      ])
    );
    // A negative pattern would take precedence and could exclude admin paths.
    expect(runWorkerFirst.filter(pattern => pattern.startsWith("!"))).toEqual(
      []
    );
  });

  it("has no file under public/ that would be served at an admin path", () => {
    const files = listFiles(new URL("../../public/", import.meta.url));

    expect(files.length).toBeGreaterThan(0);
    expect(files.filter(isAdminAssetPath)).toEqual([]);
  });

  it.each([
    ["admin/index.html", true],
    ["Admin.html", true],
    ["api/admin/x.json", true],
    ["images/admin-logo.png", false],
    ["administrador/foto.png", false],
  ])("treats public/%s as an admin path: %s", (path, expected) => {
    expect(isAdminAssetPath(path)).toBe(expected);
  });

  // Unknown admin paths must match an on-demand route; otherwise the adapter
  // serves the static 404 page without running the middleware.
  // The page's 404 and its menu: admin-shell.test.ts.
  it("routes unknown /admin/* paths to an on-demand catch-all page", () => {
    const page = readFileSync(
      new URL("../pages/admin/[...path].astro", import.meta.url),
      "utf8"
    );

    expect(page).toContain("export const prerender = false;");
  });

  it("routes unknown /api/admin/* paths to an on-demand catch-all that answers 404", async () => {
    const route = await import("../pages/api/admin/[...path]");

    expect(route.prerender).toBe(false);
    const response = await route.ALL({} as Parameters<typeof route.ALL>[0]);
    expect(response.status).toBe(404);
  });
});
