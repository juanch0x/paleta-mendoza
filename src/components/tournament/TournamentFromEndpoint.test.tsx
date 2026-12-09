import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import TournamentFromEndpoint, {
  TournamentGone,
  TournamentLoadError,
} from "./TournamentFromEndpoint";

describe("TournamentFromEndpoint", () => {
  it("renders only the loading placeholder on the server", () => {
    const html = renderToStaticMarkup(
      <TournamentFromEndpoint src="/api/torneos/clausura-regatas-2026.json" />
    );

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Cargando torneo…");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain('tabindex="-1"');
    expect(html).not.toContain("clausura-regatas-2026");
  });

  it("offers a retry when the tournament could not be loaded", () => {
    const html = renderToStaticMarkup(
      <TournamentLoadError onRetry={() => {}} />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain(
      "No pudimos cargar el torneo. Revisá tu conexión y probá de nuevo."
    );
    expect(html).toContain(">Reintentar</button>");
  });

  it("links to the tournaments, without a retry, when the tournament is gone", () => {
    const html = renderToStaticMarkup(<TournamentGone />);

    expect(html).toContain("Este torneo ya no está disponible.");
    expect(html).toContain('href="/torneos/"');
    expect(html).toContain(">Ver torneos</a>");
    expect(html).not.toContain("Reintentar");
  });
});
