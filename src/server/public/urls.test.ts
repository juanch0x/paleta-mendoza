import { describe, expect, it } from "vitest";

import { trailingSlashRedirect, withTrailingSlash } from "./urls";

describe("withTrailingSlash", () => {
  it("adds a trailing slash to a page path", () => {
    expect(withTrailingSlash("/jugadores/ana")).toBe("/jugadores/ana/");
  });

  it("keeps a path that already ends in a slash", () => {
    expect(withTrailingSlash("/jugadores/")).toBe("/jugadores/");
  });

  it("leaves file paths alone", () => {
    expect(withTrailingSlash("/jugadores/registro.json")).toBe(
      "/jugadores/registro.json"
    );
    expect(withTrailingSlash("/sitemap-jugadores.xml")).toBe(
      "/sitemap-jugadores.xml"
    );
  });
});

describe("trailingSlashRedirect", () => {
  const at = (path: string) => new URL(path, "https://example.test");

  it("redirects a page path without the slash to the slash form", () => {
    expect(trailingSlashRedirect(at("/jugadores/ana/2026"))).toBe(
      "/jugadores/ana/2026/"
    );
    expect(trailingSlashRedirect(at("/estadisticas"))).toBe("/estadisticas/");
  });

  it("keeps the query string", () => {
    expect(trailingSlashRedirect(at("/jugadores?q=ana"))).toBe(
      "/jugadores/?q=ana"
    );
  });

  it("does not redirect the slash form", () => {
    expect(trailingSlashRedirect(at("/jugadores/ana/"))).toBeUndefined();
  });
});
