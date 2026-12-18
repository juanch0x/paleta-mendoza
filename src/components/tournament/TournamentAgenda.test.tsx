import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ActiveTournament } from "@/data/active-tournament";
import { cacheActiveTournament } from "@/data/active-tournament-cache";
import { clubs } from "@/data/clubs";
import TournamentAgenda from "./TournamentAgenda";
import type { TournamentViewIdentity } from "./TournamentViewHeader";

/** Núcleo GYE, as its evento page renders it: one set to 21. */
const NUCLEO_SCORING = { mejorDe: 1, tantos: [21] };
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

const createMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
  };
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
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the event identity and links back to the event page, never to /torneo", () => {
    const source = {
      parejasUrl: "https://example.test/nucleo/parejas.csv",
      partidosUrl: "https://example.test/nucleo/partidos.csv",
    };
    cacheActiveTournament(
      source,
      sampleTournament(todayInMendoza()),
      new Date("2026-12-04T18:00:00-03:00")
    );

    const html = renderToStaticMarkup(
      <TournamentAgenda
        parejasUrl={source.parejasUrl}
        partidosUrl={source.partidosUrl}
        scoringRule={NUCLEO_SCORING}
        identity={nucleoIdentity}
      />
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
    const source = {
      parejasUrl: "https://example.test/invalid/parejas.csv",
      partidosUrl: "https://example.test/invalid/partidos.csv",
    };
    cacheActiveTournament(
      source,
      sampleTournament(todayInMendoza(), {
        raw: "21-x",
        reason: "unparseable",
      }),
      new Date("2026-12-04T18:00:00-03:00")
    );

    const html = renderToStaticMarkup(
      <TournamentAgenda
        parejasUrl={source.parejasUrl}
        partidosUrl={source.partidosUrl}
        scoringRule={NUCLEO_SCORING}
        identity={nucleoIdentity}
      />
    );

    expect(html).toContain("Error de carga");
    expect(html).toContain("21-x");
  });

  it("keeps the federation header and links when identity is omitted", () => {
    const source = {
      parejasUrl: "https://example.test/federation/parejas.csv",
      partidosUrl: "https://example.test/federation/partidos.csv",
    };
    cacheActiveTournament(
      source,
      sampleTournament(todayInMendoza()),
      new Date("2026-12-04T18:00:00-03:00")
    );

    const html = renderToStaticMarkup(
      <TournamentAgenda
        parejasUrl={source.parejasUrl}
        partidosUrl={source.partidosUrl}
      />
    );

    expect(html).toContain('href="/torneo/"');
    expect(html).toContain("Federación de Paleta de Mendoza");
  });
});
