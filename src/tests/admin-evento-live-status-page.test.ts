import { describe, expect, it } from "vitest";

// Source checks of the evento "Demora y aviso" page (issue 39), a copy of
// the torneo's (admin-live-status-page.test.ts pins that one): the same
// fields the shared handler reads, run by the evento's route, its links
// in Eventos and its words for an evento. The .astro pages cannot be
// rendered under Vitest, so their sources are read.

const read = (glob: Record<string, string>) => Object.values(glob)[0] ?? "";
const evento = read(
  import.meta.glob<string>("../pages/admin/eventos/[[]slug]/demora.astro", {
    query: "?raw",
    import: "default",
    eager: true,
  })
);
const torneo = read(
  import.meta.glob<string>("../pages/admin/torneos/[[]slug]/demora.astro", {
    query: "?raw",
    import: "default",
    eager: true,
  })
);

/** The lines that bind a field, a value or an id the handler reads. */
const bindings = (source: string) =>
  source
    .split("\n")
    .map(line => line.trim())
    .filter(line =>
      /LIVE_STATUS_FIELD|CLEAR_NOTICE_ACTION|form\.values/.test(line)
    )
    .filter(line => !line.startsWith("import") && !line.startsWith("//"));

describe("the evento's Demora y aviso page", () => {
  it("binds the same fields as the torneo's page", () => {
    expect(evento).not.toBe("");
    expect(bindings(evento)).toEqual(bindings(torneo));
  });

  it("runs the shared handler through the evento's route", () => {
    expect(evento).toContain(
      "await eventoLiveStatusRoute(Astro, tournamentLiveStatusPage)"
    );
  });

  it("keeps its links in Eventos and says evento, never torneo, on screen", () => {
    expect(evento).not.toContain("TOURNAMENTS_PATH");
    expect(evento).not.toMatch(/tournamentPath\(slug\)/);
    const markup = evento.slice(evento.lastIndexOf("---"));
    expect(markup).not.toMatch(/torneo/i);
  });
});
