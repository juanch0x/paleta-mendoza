import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import TournamentFromEndpoint, {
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
    expect(html).not.toContain("clausura-regatas-2026");
  });

  it("offers a retry when the tournament could not be loaded", () => {
    const html = renderToStaticMarkup(
      <TournamentLoadError onRetry={() => {}} />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("No pudimos cargar el torneo.");
    expect(html).toContain(">Reintentar</button>");
  });
});
