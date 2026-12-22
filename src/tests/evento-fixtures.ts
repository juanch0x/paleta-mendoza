import type { StoredEvento } from "../data/repositories/memory";
import { stageIdOfFase } from "../db/stages";
import { serializeScoring } from "../domain/tournament-scoring";

// Eventos for the repository contract tests, written once and turned into
// both the SQL of a local D1 and the in-memory adapter's documents, so both
// adapters hold the same data.
//
// - copa-verano (finished): two categories with different scorings, Goma
//   (best of 1 to 21) shown first by `sort_order` though created second,
//   and Primera (the federation's 12, 12, 7). The same "21-15" result is
//   valid in Goma and invalid in Primera. Ana plays both categories, and two
//   pairs of Goma (a player may be in several pairs of one evento category).
// - torneo-otono (in progress): a delay and a notice.
// - borrador (draft): never public.
//
// UNLISTED_EVENTOS (issue 44), apart so the lists above stay as they are:
// two public eventos that `/eventos` and the sitemap leave out, one in
// progress and one finished, and an unlisted draft.

export const EVENTO_CLUB = {
  id: "gimnasia-y-esgrima",
  name: "Gimnasia y Esgrima",
  logoPath: "/images/clubs/gimnasia-y-esgrima.png",
} as const;

const PLAYERS = [
  { id: 1, slug: "ana-diaz", name: "Ana Díaz" },
  { id: 2, slug: "beto-paz", name: "Beto Paz" },
  { id: 3, slug: "caro-sosa", name: "Caro Sosa" },
  { id: 4, slug: "dani-gil", name: "Dani Gil" },
] as const;
const player = (id: number) => PLAYERS.find(p => p.id === id)!;

const GOMA = { bestOf: 1, targets: [21] };
const FEDERATION = { bestOf: 3, targets: [12, 12, 7] };

export type FixtureEvento = {
  id: number;
  slug: string;
  nombre: string;
  status: StoredEvento["status"];
  /** "Mostrar en la lista de eventos"; absent: listed (the column default). */
  listed?: boolean;
  live?: {
    delayMinutes: number | null;
    notice: string | null;
    noticeUpdatedAt: string | null;
  };
  categories: {
    id: number;
    nombre: string;
    scoring: { bestOf: number; targets: number[] };
    sortOrder: number;
  }[];
  pairs: {
    id: number;
    category: number;
    zona?: string;
    players: [number, number];
  }[];
  matches: {
    number: number;
    category: number;
    fase: string;
    zona?: string;
    scheduledAt?: string;
    nota?: string;
    sets?: [number, number][];
    sides?: [number, number];
  }[];
};

export const EVENTOS: FixtureEvento[] = [
  {
    id: 1,
    slug: "copa-verano",
    nombre: "Copa Verano",
    status: "finished",
    categories: [
      { id: 11, nombre: "Primera", scoring: FEDERATION, sortOrder: 20 },
      { id: 12, nombre: "Goma", scoring: GOMA, sortOrder: 10 },
    ],
    pairs: [
      { id: 21, category: 11, zona: "A", players: [1, 2] },
      { id: 22, category: 11, zona: "A", players: [3, 4] },
      { id: 23, category: 12, players: [1, 3] },
      { id: 24, category: 12, players: [2, 4] },
      { id: 25, category: 12, players: [1, 4] },
    ],
    matches: [
      {
        number: 1,
        category: 11,
        fase: "grupo",
        zona: "A",
        scheduledAt: "2026-12-04T17:00",
        sets: [
          [12, 8],
          [12, 10],
        ],
        sides: [21, 22],
      },
      {
        number: 2,
        category: 11,
        fase: "final",
        scheduledAt: "2026-12-05T20:00",
        sets: [[21, 15]],
        sides: [22, 21],
      },
      {
        number: 3,
        category: 12,
        fase: "final",
        scheduledAt: "2026-12-05T19:00",
        nota: "Cancha 1",
        sets: [[21, 15]],
        sides: [23, 24],
      },
      { number: 4, category: 12, fase: "semi", sides: [25, 23] },
    ],
  },
  {
    id: 2,
    slug: "torneo-otono",
    nombre: "Torneo Otoño",
    status: "in_progress",
    live: {
      delayMinutes: 15,
      notice: "Se juega en la cancha 2",
      noticeUpdatedAt: "2027-03-07T13:00:00.000Z",
    },
    categories: [{ id: 13, nombre: "Goma", scoring: GOMA, sortOrder: 10 }],
    pairs: [
      { id: 31, category: 13, zona: "A", players: [1, 2] },
      { id: 32, category: 13, zona: "A", players: [3, 4] },
    ],
    matches: [
      {
        number: 1,
        category: 13,
        fase: "grupo",
        zona: "A",
        scheduledAt: "2027-03-07T10:30",
        sets: [[21, 9]],
        sides: [31, 32],
      },
    ],
  },
  {
    id: 3,
    slug: "borrador",
    nombre: "Borrador",
    status: "draft",
    categories: [{ id: 14, nombre: "Goma", scoring: GOMA, sortOrder: 10 }],
    pairs: [{ id: 41, category: 14, players: [1, 2] }],
    matches: [],
  },
];

/** Unlisted eventos (issue 44): public by link only, or a draft. */
export const UNLISTED_EVENTOS: FixtureEvento[] = [
  {
    id: 6,
    slug: "cuadrangular-en-curso",
    nombre: "Cuadrangular en curso",
    status: "in_progress",
    listed: false,
    categories: [{ id: 17, nombre: "Goma", scoring: GOMA, sortOrder: 10 }],
    pairs: [
      { id: 61, category: 17, players: [1, 2] },
      { id: 62, category: 17, players: [3, 4] },
    ],
    matches: [
      {
        number: 1,
        category: 17,
        fase: "final",
        scheduledAt: "2027-04-03T18:00",
        sides: [61, 62],
      },
    ],
  },
  {
    id: 7,
    slug: "cuadrangular-jugado",
    nombre: "Cuadrangular jugado",
    status: "finished",
    listed: false,
    categories: [{ id: 18, nombre: "Goma", scoring: GOMA, sortOrder: 10 }],
    pairs: [
      { id: 71, category: 18, players: [1, 3] },
      { id: 72, category: 18, players: [2, 4] },
    ],
    matches: [
      {
        number: 1,
        category: 18,
        fase: "final",
        scheduledAt: "2027-01-09T18:00",
        sets: [[21, 17]],
        sides: [71, 72],
      },
    ],
  },
  {
    id: 8,
    slug: "cuadrangular-borrador",
    nombre: "Cuadrangular borrador",
    status: "draft",
    listed: false,
    categories: [{ id: 19, nombre: "Goma", scoring: GOMA, sortOrder: 10 }],
    pairs: [],
    matches: [],
  },
];

const q = (value: string | number | undefined | null) =>
  value === undefined || value === null
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : `'${value.replaceAll("'", "''")}'`;

/** The players, as SQL (they may already exist: `INSERT OR IGNORE`). */
export const EVENTO_PLAYERS_SQL = `INSERT OR IGNORE INTO players (id, slug, name) VALUES ${PLAYERS.map(p => `(${p.id}, ${q(p.slug)}, ${q(p.name)})`).join(", ")}`;

/** Eventos as SQL statements (the club and players must exist). */
export const eventosSql = (eventos: readonly FixtureEvento[]): string[] =>
  eventos.flatMap(evento => [
    `INSERT INTO unofficial_tournaments (id, slug, name, club_id, status, delay_minutes, notice, notice_updated_at, listed) VALUES (${evento.id}, ${q(evento.slug)}, ${q(evento.nombre)}, ${q(EVENTO_CLUB.id)}, ${q(evento.status)}, ${q(evento.live?.delayMinutes)}, ${q(evento.live?.notice)}, ${q(evento.live?.noticeUpdatedAt)}, ${evento.listed === false ? 0 : 1})`,
    ...evento.categories.map(
      c =>
        `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (${c.id}, ${evento.id}, ${q(c.nombre)}, ${q(serializeScoring(c.scoring))}, ${c.sortOrder})`
    ),
    ...evento.pairs.map(
      p =>
        `INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (${p.id}, ${evento.id}, ${p.category}, ${q(p.zona)}, ${p.players[0]}, ${p.players[1]})`
    ),
    ...evento.matches.map(
      m =>
        `INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, note, sets, side_a_pair_id, side_b_pair_id) VALUES (${evento.id}, ${m.category}, ${q(stageIdOfFase(m.fase))}, ${m.number}, ${q(m.zona)}, ${q(m.scheduledAt)}, ${q(m.nota)}, ${q(m.sets && JSON.stringify(m.sets))}, ${q(m.sides?.[0])}, ${q(m.sides?.[1])})`
    ),
  ]);

/** The fixture eventos, as SQL statements. */
export const EVENTOS_SQL: string[] = eventosSql(EVENTOS);

/** Eventos as the in-memory adapter's documents. */
export const storedEventos = (
  eventos: readonly FixtureEvento[]
): StoredEvento[] =>
  eventos.map(evento => {
    const categoria = (id: number) =>
      evento.categories.find(c => c.id === id)!.nombre;
    const pareja = (id: number) => {
      const pair = evento.pairs.find(p => p.id === id)!;
      return {
        id: String(pair.id),
        categoria: categoria(pair.category),
        ...(pair.zona && { zona: pair.zona }),
        nombre: pair.players.map(n => player(n).name).join(" / "),
      };
    };
    return {
      slug: evento.slug,
      nombre: evento.nombre,
      club: EVENTO_CLUB,
      status: evento.status,
      ...(evento.listed !== undefined && { listed: evento.listed }),
      ...(evento.live && { liveStatus: evento.live }),
      categorias: [...evento.categories]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(c => ({ nombre: c.nombre, scoring: c.scoring })),
      parejas: evento.pairs.map(p => ({
        ...pareja(p.id),
        jugadores: [
          player(p.players[0]).slug,
          player(p.players[1]).slug,
        ] as const,
      })),
      partidos: evento.matches.map(m => {
        const [fecha, hora] = m.scheduledAt?.split("T") ?? [];
        return {
          id: String(m.number),
          categoria: categoria(m.category),
          fase: m.fase,
          ...(m.zona && { zona: m.zona }),
          ...(fecha && { fecha }),
          ...(hora && { hora }),
          ...(m.nota && { nota: m.nota }),
          sets: m.sets ?? [],
          a: m.sides
            ? { tipo: "pareja" as const, pareja: pareja(m.sides[0]) }
            : { tipo: "label" as const, label: "A definir" },
          b: m.sides
            ? { tipo: "pareja" as const, pareja: pareja(m.sides[1]) }
            : { tipo: "label" as const, label: "A definir" },
        };
      }),
    };
  });

/** The fixture eventos as the in-memory adapter's documents. */
export const STORED_EVENTOS: StoredEvento[] = storedEventos(EVENTOS);
