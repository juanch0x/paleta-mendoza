import {
  isoYear,
  tournamentDate,
  tournamentEndDate,
  type ArchivedPareja,
  type ArchivedTournament,
} from "./archived-tournament.js";
import {
  compareCategories,
  isLowerCategory,
  type OrderedCategory,
} from "./categories.js";
import { matchResult } from "./match-result.js";
import type { Player, Posicion } from "./player.js";
import { categoryOn, positionIn } from "./player-official.js";

/** Figures the annual table shows and orders by. */
export type TableFigures = {
  titulos: number;
  finales: number;
  partidosGanados: number;
  partidosPerdidos: number;
};

/** A player as a table row shows them: the profile link and the name. */
export type TablePlayer = Pick<Player, "id" | "nombreOficial">;

export type AnnualTableRow = TableFigures & {
  player: TablePlayer;
  /** Rank among regular rows (ties share it); undefined for promoted rows. */
  puesto: number | undefined;
  /**
   * True when the player was promoted out of the table's category: their
   * official category at the end of the period is higher than the table's.
   */
  ascendio: boolean;
};

export type AnnualTable = {
  categoria: string;
  posicion: Posicion;
  filas: AnnualTableRow[];
};

/**
 * The single ordering criterion of the annual table: titles, then finals,
 * then matches won. Replace it here when the federation's points table arrives.
 */
export function compareTableFigures(a: TableFigures, b: TableFigures): number {
  return (
    b.titulos - a.titulos ||
    b.finales - a.finales ||
    b.partidosGanados - a.partidosGanados
  );
}

const POSITION_ORDER: readonly Posicion[] = ["delantero", "zaguero"];

const emptyTableFigures = (): TableFigures => ({
  titulos: 0,
  finales: 0,
  partidosGanados: 0,
  partidosPerdidos: 0,
});

const addTableFigures = (into: TableFigures, from: TableFigures) => {
  into.titulos += from.titulos;
  into.finales += from.finales;
  into.partidosGanados += from.partidosGanados;
  into.partidosPerdidos += from.partidosPerdidos;
};

/** A player's figures under one category and position, before ranking. */
export type AnnualTableEntry = {
  player: TablePlayer;
  categoria: string;
  posicion: Posicion;
  figures: TableFigures;
  /**
   * The player's official category at the end of the period (the last match
   * date of its tournaments); undefined when none applies.
   */
  categoriaFinal: string | undefined;
};

/**
 * Annual tables per category and position over the given tournaments. The
 * caller picks the set (a year, an edition, a single tournament).
 *
 * A tournament counts for a player only in the official category held on the
 * tournament date (`tournamentDate`), under the position of that year.
 * Matches played in another category (playing up) count in no table. A
 * player whose official category at the end of the period (the last match
 * date) is higher than the table's, by the order of `categories`, was
 * promoted out of it: their row stays, unranked. Players without
 * an official category or a position for the year are left out. Categories
 * are ordered by `categories`.
 */
export function buildAnnualTables(
  players: readonly Player[],
  tournaments: readonly ArchivedTournament[],
  categories: readonly OrderedCategory[]
): AnnualTable[] {
  return annualTablesOf(annualTableEntries(players, tournaments), categories);
}

/**
 * Each player's figures per category and position over the tournaments, as
 * `buildAnnualTables` counts them: the reference the SQL aggregation in D1
 * is tested against. Every pair of a counted tournament gives its players an
 * entry, even without a match.
 */
export function annualTableEntries(
  players: readonly Player[],
  tournaments: readonly ArchivedTournament[]
): AnnualTableEntry[] {
  const entries = new Map<string, AnnualTableEntry>();
  const byId = new Map(players.map(p => [p.id, p]));
  const periodEnd = latestEndDate(tournaments);

  for (const tournament of tournaments) {
    const fecha = tournamentDate(tournament);
    if (!fecha) continue;
    for (const pareja of tournament.parejas) {
      const figures = pairFigures(tournament, pareja);
      for (const id of pareja.jugadores) {
        const player = byId.get(id);
        const official = player && categoryOn(player, fecha)?.categoria;
        const posicion = player && positionIn(player, isoYear(fecha));
        if (!player || !posicion || official !== pareja.categoria) continue;

        const key = `${pareja.categoria}|${posicion.posicion}|${id}`;
        const entry = entries.get(key) ?? {
          player: { id: player.id, nombreOficial: player.nombreOficial },
          categoria: pareja.categoria,
          posicion: posicion.posicion,
          figures: emptyTableFigures(),
          categoriaFinal: periodEnd && categoryOn(player, periodEnd)?.categoria,
        };
        entries.set(key, entry);
        addTableFigures(entry.figures, figures);
      }
    }
  }
  return [...entries.values()];
}

/**
 * The annual tables of these entries: one per category and position, rows
 * ranked, promoted rows (`categoriaFinal` higher than the table's) unranked.
 * Ordered by `categories`, then delanteros first.
 */
export function annualTablesOf(
  entries: readonly AnnualTableEntry[],
  categories: readonly OrderedCategory[]
): AnnualTable[] {
  const tables = new Map<string, AnnualTable>();
  for (const entry of entries) {
    const key = `${entry.categoria}|${entry.posicion}`;
    const table = tables.get(key) ?? {
      categoria: entry.categoria,
      posicion: entry.posicion,
      filas: [],
    };
    tables.set(key, table);
    table.filas.push({
      player: entry.player,
      ...entry.figures,
      puesto: undefined,
      ascendio:
        !!entry.categoriaFinal &&
        isLowerCategory(entry.categoria, entry.categoriaFinal, categories),
    });
  }

  for (const table of tables.values()) rankRows(table.filas);

  return [...tables.values()].sort(
    (a, b) =>
      compareCategories(a.categoria, b.categoria, categories) ||
      POSITION_ORDER.indexOf(a.posicion) - POSITION_ORDER.indexOf(b.posicion)
  );
}

/**
 * Sorts rows by the table criterion and ranks regular rows; ties share a rank.
 * Promoted rows keep their place but take no rank.
 */
function rankRows(filas: AnnualTableRow[]): void {
  filas.sort(
    (a, b) =>
      compareTableFigures(a, b) ||
      a.player.nombreOficial.localeCompare(b.player.nombreOficial, "es") ||
      // Same figures and name: the slug decides, so every store's row order
      // gives the same table.
      (a.player.id < b.player.id ? -1 : a.player.id > b.player.id ? 1 : 0)
  );
  let ranked = 0;
  let previous: AnnualTableRow | undefined;
  for (const fila of filas) {
    if (fila.ascendio) continue;
    ranked += 1;
    fila.puesto =
      previous && compareTableFigures(previous, fila) === 0
        ? previous.puesto
        : ranked;
    previous = fila;
  }
}

/** The last match date over every tournament; undefined when none is dated. */
function latestEndDate(
  tournaments: readonly ArchivedTournament[]
): string | undefined {
  let latest: string | undefined;
  for (const tournament of tournaments) {
    const end = tournamentEndDate(tournament);
    if (end && (!latest || end > latest)) latest = end;
  }
  return latest;
}

/** A pair's table figures in one tournament: matches, final reached, title. */
function pairFigures(
  tournament: ArchivedTournament,
  pareja: ArchivedPareja
): TableFigures {
  const figures = emptyTableFigures();
  for (const partido of tournament.partidos) {
    if (partido.a.tipo !== "pareja" || partido.b.tipo !== "pareja") continue;
    const isA = partido.a.pareja.id === pareja.id;
    if (!isA && partido.b.pareja.id !== pareja.id) continue;
    if (partido.fase === "final") figures.finales = 1;
    const result = matchResult(partido);
    if (!result) continue;
    const won = result.ganador.id === pareja.id;
    if (won) figures.partidosGanados += 1;
    else figures.partidosPerdidos += 1;
    if (won && partido.fase === "final") figures.titulos += 1;
  }
  return figures;
}
