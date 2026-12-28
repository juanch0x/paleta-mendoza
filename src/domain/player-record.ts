import {
  tournamentYear,
  type ArchivedTournament,
} from "./archived-tournament.js";
import { compareCategories, type OrderedCategory } from "./categories.js";
import { matchResult, setsWon } from "./match-result.js";
import type { Player } from "./player.js";

export type PlayerStats = {
  player: Player;
  titulos: number;
  subcampeonatos: number;
  historial: PlayerHistorial;
};

/**
 * Pure player statistics over archived tournaments. Returns one entry per
 * registry player, in registry order. Categories are listed in the order of
 * `categories`.
 */
export function buildPlayerStats(
  players: readonly Player[],
  tournaments: readonly ArchivedTournament[],
  categories: readonly OrderedCategory[]
): PlayerStats[] {
  const stats = new Map<string, PlayerStats>(
    players.map(player => [
      player.id,
      {
        player,
        titulos: 0,
        subcampeonatos: 0,
        historial: buildHistorial(player.id, tournaments, categories),
      },
    ])
  );

  for (const tournament of tournaments) {
    const parejas = new Map(tournament.parejas.map(p => [p.id, p]));
    for (const partido of tournament.partidos) {
      if (partido.fase !== "final") continue;
      const result = matchResult(partido);
      if (!result) continue;
      for (const id of parejas.get(result.ganador.id)?.jugadores ?? []) {
        const entry = stats.get(id);
        if (entry) entry.titulos += 1;
      }
      for (const id of parejas.get(result.perdedor.id)?.jugadores ?? []) {
        const entry = stats.get(id);
        if (entry) entry.subcampeonatos += 1;
      }
    }
  }

  return [...stats.values()];
}

/** Figures of a player's record over a set of tournaments. */
export type RecordFigures = {
  titulos: number;
  subcampeonatos: number;
  finales: number;
  semifinales: number;
  partidosGanados: number;
  partidosPerdidos: number;
  setsGanados: number;
  setsPerdidos: number;
  /** Distinct partners the player won at least one title with. */
  companerosCampeones: number;
};

export type CategoryRecord = {
  categoria: string;
  figuras: RecordFigures;
};

export type YearRecord = {
  anio: number;
  total: RecordFigures;
  /** Categories played that year, highest category first. */
  porCategoria: CategoryRecord[];
};

/** A player's full record: overall, by year (newest first) and by category. */
export type PlayerHistorial = {
  total: RecordFigures;
  /** Tournaments without match dates count in the totals but in no year. */
  porAnio: YearRecord[];
  /** All years combined, highest category first. */
  porCategoria: CategoryRecord[];
};

type Tally = Omit<RecordFigures, "companerosCampeones"> & {
  companeros: Set<string>;
};

const emptyTally = (): Tally => ({
  titulos: 0,
  subcampeonatos: 0,
  finales: 0,
  semifinales: 0,
  partidosGanados: 0,
  partidosPerdidos: 0,
  setsGanados: 0,
  setsPerdidos: 0,
  companeros: new Set(),
});

const toFigures = ({ companeros, ...rest }: Tally): RecordFigures => ({
  ...rest,
  companerosCampeones: companeros.size,
});

const mergeTallies = (tallies: readonly Tally[]): Tally => {
  const merged = emptyTally();
  for (const { companeros, ...counts } of tallies) {
    for (const key of Object.keys(counts) as (keyof typeof counts)[])
      merged[key] += counts[key];
    for (const id of companeros) merged.companeros.add(id);
  }
  return merged;
};

/** A year and category of the record; `anio` is undefined for undated tournaments. */
type Slice = { anio: number | undefined; categoria: string; tally: Tally };

const categoryRecords = (
  slices: readonly Slice[],
  categories: readonly OrderedCategory[]
): CategoryRecord[] =>
  [...new Set(slices.map(s => s.categoria))]
    .map(categoria => ({
      categoria,
      figuras: toFigures(
        mergeTallies(
          slices.filter(s => s.categoria === categoria).map(s => s.tally)
        )
      ),
    }))
    .sort((a, b) => compareCategories(a.categoria, b.categoria, categories));

/**
 * One of a player's pairs in one tournament, with the figures its matches
 * against another pair give: the unit the record adds up, and what a store
 * can aggregate per player without sending matches. `partidos` counts those
 * matches; a pair without any adds nothing to the record.
 */
export type PairRecord = {
  /** The tournament's slug. */
  torneo: string;
  categoria: string;
  /** The partner's player id. */
  companero: string | undefined;
  partidos: number;
  titulos: number;
  subcampeonatos: number;
  partidosGanados: number;
  partidosPerdidos: number;
  setsGanados: number;
  setsPerdidos: number;
  /** Whether the pair played a final, scored or not. */
  final: boolean;
  /** Whether the pair played a semifinal, scored or not. */
  semi: boolean;
};

/**
 * Every pair `playerId` played in the tournaments, with its figures: the
 * reference the store's per-player aggregation is tested against. Only
 * matches between two pairs count; sets count even when the match has no
 * winner, wins and losses only when it has one (`matchResult`).
 */
export function playerPairRecords(
  playerId: string,
  tournaments: readonly ArchivedTournament[]
): PairRecord[] {
  return tournaments.flatMap(tournament =>
    tournament.parejas
      .filter(pareja => pareja.jugadores.includes(playerId))
      .map(pareja => {
        const record: PairRecord = {
          torneo: tournament.slug,
          categoria: pareja.categoria,
          companero: pareja.jugadores.find(id => id !== playerId),
          partidos: 0,
          titulos: 0,
          subcampeonatos: 0,
          partidosGanados: 0,
          partidosPerdidos: 0,
          setsGanados: 0,
          setsPerdidos: 0,
          final: false,
          semi: false,
        };
        for (const partido of tournament.partidos) {
          if (partido.a.tipo !== "pareja" || partido.b.tipo !== "pareja")
            continue;
          const isA = partido.a.pareja.id === pareja.id;
          if (!isA && partido.b.pareja.id !== pareja.id) continue;
          record.partidos += 1;
          if (partido.fase === "final") record.final = true;
          if (partido.fase === "semi") record.semi = true;
          const [setsA, setsB] = setsWon(partido.sets);
          record.setsGanados += isA ? setsA : setsB;
          record.setsPerdidos += isA ? setsB : setsA;
          const result = matchResult(partido);
          if (!result) continue;
          const won = result.ganador.id === pareja.id;
          if (won) record.partidosGanados += 1;
          else record.partidosPerdidos += 1;
          if (partido.fase !== "final") continue;
          if (won) record.titulos += 1;
          else record.subcampeonatos += 1;
        }
        return record;
      })
  );
}

/**
 * A player's record from their pair records, each with its tournament's
 * year (undefined for an undated tournament: it counts in the totals but in
 * no year). A final or semifinal counts once per tournament and category,
 * even across two pairs. Titles name the partner they were won with.
 */
export function historialOf(
  records: readonly (PairRecord & { anio: number | undefined })[],
  categories: readonly OrderedCategory[]
): PlayerHistorial {
  const slices: Slice[] = [];
  const sliceFor = (anio: number | undefined, categoria: string) => {
    let slice = slices.find(s => s.anio === anio && s.categoria === categoria);
    if (!slice) {
      slice = { anio, categoria, tally: emptyTally() };
      slices.push(slice);
    }
    return slice.tally;
  };

  // Phases reached per tournament and slice, so a final or semi counts once.
  const reached = new Map<
    string,
    { tally: Tally; final: boolean; semi: boolean }
  >();
  for (const record of records) {
    if (record.partidos === 0) continue;
    const tally = sliceFor(record.anio, record.categoria);
    tally.setsGanados += record.setsGanados;
    tally.setsPerdidos += record.setsPerdidos;
    tally.partidosGanados += record.partidosGanados;
    tally.partidosPerdidos += record.partidosPerdidos;
    tally.titulos += record.titulos;
    tally.subcampeonatos += record.subcampeonatos;
    if (record.titulos > 0 && record.companero)
      tally.companeros.add(record.companero);
    const key = `${record.torneo}|${record.anio}|${record.categoria}`;
    const phases = reached.get(key) ?? { tally, final: false, semi: false };
    phases.final ||= record.final;
    phases.semi ||= record.semi;
    reached.set(key, phases);
  }
  for (const { tally, final, semi } of reached.values()) {
    if (final) tally.finales += 1;
    if (semi) tally.semifinales += 1;
  }

  const years = [
    ...new Set(slices.flatMap(s => (s.anio === undefined ? [] : [s.anio]))),
  ].sort((a, b) => b - a);
  return {
    total: toFigures(mergeTallies(slices.map(s => s.tally))),
    porAnio: years.map(anio => {
      const ofYear = slices.filter(s => s.anio === anio);
      return {
        anio,
        total: toFigures(mergeTallies(ofYear.map(s => s.tally))),
        porCategoria: categoryRecords(ofYear, categories),
      };
    }),
    porCategoria: categoryRecords(slices, categories),
  };
}

function buildHistorial(
  playerId: string,
  tournaments: readonly ArchivedTournament[],
  categories: readonly OrderedCategory[]
): PlayerHistorial {
  return historialOf(
    tournaments.flatMap((tournament, i) =>
      playerPairRecords(playerId, [{ ...tournament, slug: String(i) }]).map(
        record => ({ ...record, anio: tournamentYear(tournament) })
      )
    ),
    categories
  );
}
