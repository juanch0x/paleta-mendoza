import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { clubs } from "@/data/clubs";
import TournamentViewHeader, {
  type TournamentViewIdentity,
} from "./TournamentViewHeader";

const eventIdentity: TournamentViewIdentity = {
  eyebrow: "Torneo",
  name: "Torneo Núcleo GYE",
  hostClubName: clubs["gimnasia-y-esgrima"].name,
  clubId: "gimnasia-y-esgrima",
  generalHref: "/eventos/nucleo-gye-2026/",
  agendaHref: "/eventos/nucleo-gye-2026/agenda/",
};

describe("TournamentViewHeader", () => {
  it("links an event's main view to its agenda and never to /torneo", () => {
    const html = renderToStaticMarkup(
      <TournamentViewHeader activeView="general" identity={eventIdentity} />
    );

    expect(html).toContain("Torneo Núcleo GYE");
    expect(html).toContain("Gimnasia y Esgrima");
    expect(html).toContain('href="/eventos/nucleo-gye-2026/agenda/"');
    expect(html).not.toContain('href="/eventos/nucleo-gye-2026/"');
    expect(html).not.toContain('href="/torneo');
    expect(html).not.toContain("Federación de Paleta de Mendoza");
  });

  it("links an event's agenda back to its main view and never to /torneo", () => {
    const html = renderToStaticMarkup(
      <TournamentViewHeader activeView="agenda" identity={eventIdentity} />
    );

    expect(html).toContain("Torneo Núcleo GYE");
    expect(html).toContain("Gimnasia y Esgrima");
    expect(html).toContain('href="/eventos/nucleo-gye-2026/"');
    expect(html).not.toContain('href="/eventos/nucleo-gye-2026/agenda/"');
    expect(html).not.toContain('href="/torneo');
    expect(html).not.toContain("Federación de Paleta de Mendoza");
  });
});
