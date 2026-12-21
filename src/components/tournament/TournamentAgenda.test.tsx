import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ActiveTournament } from "@/data/tournament-data";
import { clubs } from "@/data/clubs";
import TournamentAgenda from "./TournamentAgenda";
import type { TournamentViewIdentity } from "./TournamentViewHeader";

const nucleoIdentity: TournamentViewIdentity = {
  eyebrow: "Torneo",
  name: "Torneo Núcleo GYE",
  hostClubName: clubs["gimnasia-y-esgrima"].name,
  clubId: "gimnasia-y-esgrima",
  generalHref: "/eventos/nucleo-gye-2026/",
  agendaHref: "/eventos/nucleo-gye-2026/agenda/",
};

const todayInMendoza = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Mendoza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value;
  return [value("year"), value("month"), value("day")].join("-");
};

const sampleTournament = (
  date: string,
  resultadoInvalido?: { raw: string; reason: string }
): ActiveTournament => ({
  parejas: [
    {
      id: "N1A-1",
      categoria: "Núcleo A",
      zona: "A",
      nombre: "Jugador Uno / Jugador Dos",
    },
    {
      id: "N1A-2",
      categoria: "Núcleo A",
      zona: "A",
      nombre: "Jugador Tres / Jugador Cuatro",
    },
  ],
  partidos: [
    {
      id: "1",
      fecha: date,
      hora: "18:00",
      categoria: "Núcleo A",
      fase: "grupo",
      zona: "A",
      a: {
        tipo: "pareja",
        pareja: {
          id: "N1A-1",
          categoria: "Núcleo A",
          zona: "A",
          nombre: "Jugador Uno / Jugador Dos",
        },
      },
      b: {
        tipo: "pareja",
        pareja: {
          id: "N1A-2",
          categoria: "Núcleo A",
          zona: "A",
          nombre: "Jugador Tres / Jugador Cuatro",
        },
      },
      sets: resultadoInvalido ? [] : [[21, 15]],
      ...(resultadoInvalido ? { resultadoInvalido } : {}),
    },
  ],
});

describe("TournamentAgenda", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows "Actualizado" with the time the data was loaded', () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const loadedAt = new Date(2026, 11, 4, 18, 5);
    vi.setSystemTime(loadedAt);

    const html = renderToStaticMarkup(
      <TournamentAgenda
        tournament={sampleTournament("2026-12-04")}
        identity={nucleoIdentity}
      />
    );

    // The runtime's es-AR medium date and short time (12 or 24 hours
    // depending on its ICU data).
    const expected = new Intl.DateTimeFormat("es-AR", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(loadedAt);
    expect(html).toContain(`Actualizado: ${expected}`);
    expect(expected).toMatch(/4 dic 2026/);
  });

  it("renders the event identity and links back to the event page, never to /torneo", () => {
    const tournament = sampleTournament(todayInMendoza());

    const html = renderToStaticMarkup(
      <TournamentAgenda tournament={tournament} identity={nucleoIdentity} />
    );

    expect(html).toContain("Torneo Núcleo GYE");
    expect(html).toContain("Gimnasia y Esgrima");
    expect(html).toContain('href="/eventos/nucleo-gye-2026/"');
    expect(html).not.toContain('href="/torneo');
    expect(html).not.toContain("Federación de Paleta de Mendoza");
    expect(html).toContain("Finalizado");
    expect(html).toContain("21");
    expect(html).toContain("15");
  });

  it('shows "Error de carga" for an invalid result in the event agenda', () => {
    const tournament = sampleTournament(todayInMendoza(), {
      raw: "21-x",
      reason: "unparseable",
    });

    const html = renderToStaticMarkup(
      <TournamentAgenda tournament={tournament} identity={nucleoIdentity} />
    );

    expect(html).toContain("Error de carga");
    expect(html).toContain("21-x");
  });
});
