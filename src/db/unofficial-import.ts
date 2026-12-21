// The one-time import of an evento (unofficial tournament) from a snapshot
// of its sheet (issue 33): the `parejas`, `partidos` and `estado` tabs as
// CSV, plus the evento's details. Pure: the target database's players and
// the owner's decisions come in, a plan and the SQL come out. The thin
// script is scripts/import-unofficial-tournament.ts.
//
// Players: a sheet name links to a registry player only when the names are
// exactly equal. A name close to a registry player (accents, spelling, a
// possible homonym) is never linked by guessing: it waits for the owner's
// decision (`link <name> <slug>` or `new <name>`) in a decisions file. Any
// other name becomes a new player with no category history, and so no
// public profile (src/domain/public-profile.ts).

import {
  parseParejaRowsCsv,
  parsePartidosCsv,
  parseTournamentStatusCsv,
  type ParejaRow,
} from "../data/csv.js";
import { parseSets } from "../domain/parse-sets.js";
import { normalizePlayerName } from "../domain/player-names.js";
import {
  cleanPlayerName,
  validateNewPlayer,
} from "../domain/player-validation.js";
import { crearResolver } from "../domain/resolver.js";
import { slugify } from "../domain/slug.js";
import { finishProblems } from "../domain/tournament-finish.js";
import {
  isValidScoring,
  scoringRuleOf,
  serializeScoring,
  type TournamentScoring,
} from "../domain/tournament-scoring.js";
import { isReservedEventoSlug } from "../domain/tournament-validation.js";
import type { Pareja, PartidoRaw } from "../domain/types.js";
import { stageIdOfFase } from "./stages.js";

/** The evento as stored, beyond what the sheet holds. */
export type EventoDetails = {
  slug: string;
  name: string;
  clubId: string;
  /** In display order; `sort_order` is 10, 20, 30… in this order. */
  categories: readonly { name: string; scoring: TournamentScoring }[];
};

/** The three tabs of the sheet snapshot, as CSV text. */
export type EventoSnapshot = {
  parejas: string;
  partidos: string;
  estado: string;
};

/** A registry player of the target database. */
export type RegistryPlayer = { slug: string; name: string };

/** The owner's decision for a sheet name. */
export type PlayerDecision =
  | { kind: "link"; name: string; slug: string }
  | { kind: "new"; name: string };

/** How each sheet name becomes a player. */
export type PlayerPlan = {
  /** Exact name matches, and names the owner linked. */
  linked: { name: string; slug: string; decided: boolean }[];
  /** New players, inserted with no club and no category history. */
  created: { name: string; slug: string; decided: boolean }[];
  /** Close names that need a decision before anything is written. */
  undecided: { name: string; candidates: RegistryPlayer[] }[];
};

export type EventoImportPlan = PlayerPlan & {
  counts: { categories: number; pairs: number; matches: number };
  /** Problems that block the import (a bad row, a failed finish check). */
  problems: string[];
  /** Ignored data worth telling the owner about. */
  warnings: string[];
};

/** Thrown when the SQL is asked for while the plan still blocks the write. */
export class EventoImportError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Cannot import the evento:\n- ${problems.join("\n- ")}`);
    this.name = "EventoImportError";
  }
}

/**
 * Parses a decisions file: one decision per line, `link <name> <player
 * slug>` or `new <name>`. Blank lines and lines starting with `#` are
 * ignored. Throws on any other line, or on two decisions for one name.
 */
export function parsePlayerDecisions(text: string): PlayerDecision[] {
  const decisions: PlayerDecision[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const where = `decisions, line ${index + 1}`;
    const [verb, ...words] = line.split(/\s+/);
    let decision: PlayerDecision;
    if (verb === "new" && words.length > 0) {
      decision = { kind: "new", name: words.join(" ") };
    } else if (verb === "link" && words.length > 1) {
      decision = {
        kind: "link",
        name: words.slice(0, -1).join(" "),
        slug: words[words.length - 1],
      };
    } else {
      throw new Error(
        `${where}: expected "link <name> <player slug>" or "new <name>", got "${line}".`
      );
    }
    if (seen.has(decision.name))
      throw new Error(`${where}: "${decision.name}" is decided twice.`);
    seen.add(decision.name);
    decisions.push(decision);
  });
  return decisions;
}

/** Edit distance between two strings, by code point. */
function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    for (let j = 1; j <= y.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[y.length];
}

/**
 * Whether a sheet name is close to a registry name without being equal:
 * the same slug or the same name without accents and case; at most two
 * letters apart; or every word of the shorter name (two words or more) is
 * in the longer one ("Sol Moran" and "Sol Moran Díaz").
 */
export function isCloseName(sheetName: string, registryName: string): boolean {
  if (sheetName === registryName) return false;
  if (slugify(sheetName) === slugify(registryName)) return true;
  const a = normalizePlayerName(sheetName);
  const b = normalizePlayerName(registryName);
  if (editDistance(a, b) <= 2) return true;
  const [shorter, longer] = [a.split(" "), b.split(" ")].sort(
    (p, q) => p.length - q.length
  );
  return (
    shorter.length >= 2 &&
    shorter.length < longer.length &&
    shorter.every(word => longer.includes(word))
  );
}

/**
 * How each sheet name becomes a player, and the problems with the
 * decisions: a decision for a name the sheet lacks, a link to a slug the
 * registry lacks, a `new` for a name the registry already has exactly, or
 * a new player whose slug another player already has.
 */
export function planPlayers(
  sheetNames: readonly string[],
  registry: readonly RegistryPlayer[],
  decisions: readonly PlayerDecision[]
): PlayerPlan & { problems: string[] } {
  const problems: string[] = [];
  const names = [...new Set(sheetNames.map(cleanPlayerName))];
  const bySlug = new Map(registry.map(player => [player.slug, player]));
  const decisionOf = new Map(decisions.map(d => [d.name, d]));
  for (const decision of decisions)
    if (!names.includes(decision.name))
      problems.push(
        `The decision for "${decision.name}" names no player of the sheet.`
      );

  const plan: PlayerPlan = { linked: [], created: [], undecided: [] };
  const createdSlugs = new Map<string, string>();
  const create = (name: string, decided: boolean) => {
    const result = validateNewPlayer(
      { name, clubId: "" },
      { players: registry, clubIds: [] }
    );
    if (!result.ok) {
      const taken = result.errors[0].existing;
      problems.push(
        taken
          ? `Cannot create "${name}": the player "${taken.name}" (${taken.slug}) has the same slug. Link it, or rename the sheet name.`
          : `Cannot create "${name}": ${result.errors[0].message}`
      );
      return;
    }
    const other = createdSlugs.get(result.value.slug);
    if (other) {
      problems.push(
        `Cannot create both "${other}" and "${name}": they share the slug ${result.value.slug}.`
      );
      return;
    }
    createdSlugs.set(result.value.slug, name);
    plan.created.push({ name, slug: result.value.slug, decided });
  };

  for (const name of names) {
    const exact = registry.filter(player => player.name === name);
    const decision = decisionOf.get(name);
    if (exact.length === 1 && decision?.kind !== "link") {
      if (decision?.kind === "new")
        problems.push(
          `"${name}" is a registry player (${exact[0].slug}); it links, it cannot be new.`
        );
      plan.linked.push({ name, slug: exact[0].slug, decided: false });
      continue;
    }
    if (decision?.kind === "link") {
      if (bySlug.has(decision.slug))
        plan.linked.push({ name, slug: decision.slug, decided: true });
      else
        problems.push(
          `The decision links "${name}" to ${decision.slug}, which is not a registry player.`
        );
      continue;
    }
    if (decision?.kind === "new") {
      create(name, true);
      continue;
    }
    const candidates = registry.filter(
      player => exact.includes(player) || isCloseName(name, player.name)
    );
    if (candidates.length > 0) plan.undecided.push({ name, candidates });
    else create(name, false);
  }
  return { ...plan, problems };
}

const ZONE = /^[A-Z0-9]$/;

/** A real `YYYY-MM-DD` date, as the `scheduled_at` CHECK requires. */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/** A real `HH:MM` time, 00:00 to 23:59. */
function isClockTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return !!match && Number(match[1]) < 24 && Number(match[2]) < 60;
}

/** A pair as imported: category, zone and the two player names. */
type PairToImport = ParejaRow;

/** A match as imported, with its sides resolved to sheet pair ids. */
type MatchToImport = {
  /** The sheet id and stage, for the finish checks. */
  id: string;
  fase: string;
  /** Whether the sheet has a result that failed to parse. */
  invalidResult: boolean;
  number: number;
  categoria: string;
  stageId: string;
  zona?: string;
  scheduledAt?: string;
  nota?: string;
  sets: [number, number][];
  sideA: string;
  sideB: string;
};

/**
 * The pairs and matches of the sheet, with every problem that is not about
 * players: rows, stages, zones, dates, results, sides and the finish checks.
 */
export function readEventoSheet(
  event: EventoDetails,
  snapshot: EventoSnapshot
) {
  const problems: string[] = [];
  const warnings: string[] = [];
  const scoringOf = new Map(
    event.categories.map(category => [category.name, category.scoring])
  );

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.slug))
    problems.push(`The evento slug "${event.slug}" is not a slug.`);
  else if (isReservedEventoSlug(event.slug))
    problems.push(
      `The evento slug "${event.slug}" is reserved for an admin page (/admin/eventos/${event.slug}).`
    );
  if (!event.name.trim()) problems.push("The evento has no name.");
  if (event.categories.length === 0)
    problems.push("The evento has no category.");
  if (scoringOf.size !== event.categories.length)
    problems.push("Two categories of the evento share a name.");
  for (const category of event.categories)
    if (!isValidScoring(category.scoring))
      problems.push(`The category ${category.name} has an invalid scoring.`);

  const pairs: PairToImport[] = parseParejaRowsCsv(snapshot.parejas);
  const partidos: PartidoRaw[] = parsePartidosCsv(snapshot.partidos);
  if (parseTournamentStatusCsv(snapshot.estado))
    warnings.push(
      "The estado tab has a delay or a notice; a finished evento keeps neither, so it is not imported."
    );

  const pairById = new Map(pairs.map(pair => [pair.id, pair]));
  const unordered = new Map<string, string>();
  for (const pair of pairs) {
    const where = `pair ${pair.id}`;
    if (!scoringOf.has(pair.categoria))
      problems.push(
        `${where}: the category "${pair.categoria}" is not one of the evento's.`
      );
    if (pair.zona !== undefined && !ZONE.test(pair.zona))
      problems.push(
        `${where}: the zone "${pair.zona}" is not one letter or digit.`
      );
    const [first, second] = [pair.jugador_1, pair.jugador_2].map(
      cleanPlayerName
    );
    if (first === second)
      problems.push(`${where}: "${first}" is both players.`);
    const key = `${pair.categoria}|${[first, second].sort().join("|")}`;
    const other = unordered.get(key);
    if (other)
      problems.push(`${where}: the same two players as pair ${other}.`);
    else unordered.set(key, pair.id);
  }

  // A side is a pair id, or `G:<n>`/`P:<n>` (winner or loser of match n),
  // resolved with the domain resolver under the match category's scoring.
  const parejas = new Map<string, Pareja>(
    pairs.map(pair => [
      pair.id,
      {
        id: pair.id,
        categoria: pair.categoria,
        ...(pair.zona ? { zona: pair.zona } : {}),
        nombre: `${pair.jugador_1} / ${pair.jugador_2}`,
      },
    ])
  );
  const resolvers = new Map<string, ReturnType<typeof crearResolver>>();
  const resolverOf = (categoria: string) => {
    let resolver = resolvers.get(categoria);
    if (!resolver) {
      resolver = crearResolver(
        partidos,
        parejas,
        scoringRuleOf(scoringOf.get(categoria)!)
      );
      resolvers.set(categoria, resolver);
    }
    return resolver;
  };

  const numbers = new Set<number>();
  const matches: MatchToImport[] = [];
  for (const partido of partidos) {
    const where = `match ${partido.id}`;
    const number = Number(partido.id);
    if (
      !/^\d+$/.test(partido.id) ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      problems.push(`${where}: the id is not a match number.`);
    else if (numbers.has(number))
      problems.push(`${where}: the match number ${number} is repeated.`);
    numbers.add(number);

    const scoring = scoringOf.get(partido.categoria);
    if (!scoring) {
      problems.push(
        `${where}: the category "${partido.categoria}" is not one of the evento's.`
      );
      continue;
    }
    const stageId = stageIdOfFase(partido.fase);
    if (!stageId)
      problems.push(`${where}: the stage "${partido.fase}" is unknown.`);
    if (partido.zona !== undefined && !ZONE.test(partido.zona))
      problems.push(
        `${where}: the zone "${partido.zona}" is not one letter or digit.`
      );
    if (stageId === "grupo" && partido.zona === undefined)
      problems.push(`${where}: a group match needs a zone.`);
    if ((partido.fecha === undefined) !== (partido.hora === undefined))
      problems.push(`${where}: it has a date without a time, or the reverse.`);
    if (partido.fecha !== undefined && !isCalendarDate(partido.fecha))
      problems.push(
        `${where}: the date "${partido.fecha}" is not a real date.`
      );
    if (partido.hora !== undefined && !isClockTime(partido.hora))
      problems.push(`${where}: the time "${partido.hora}" is not a real time.`);

    let sets: [number, number][] = [];
    let invalidResult = false;
    try {
      sets = parseSets(partido.sets, scoringRuleOf(scoring)).map(
        ([a, b]) => [a, b] as [number, number]
      );
    } catch (error) {
      invalidResult = true;
      problems.push(
        `${where}: the result "${partido.sets.trim()}" is not valid under the scoring of ${partido.categoria} (${(error as Error).message}).`
      );
    }

    const sideOf = (value: string, side: "a" | "b") => {
      const participant = resolverOf(partido.categoria)(value);
      if (participant.tipo !== "pareja") {
        problems.push(`${where}: side ${side} "${value}" is not a pair.`);
        return "";
      }
      const pair = pairById.get(participant.pareja.id)!;
      if (pair.categoria !== partido.categoria)
        problems.push(
          `${where}: side ${side} is the pair ${pair.id} of ${pair.categoria}, not ${partido.categoria}.`
        );
      return pair.id;
    };
    const sideA = sideOf(partido.pareja_a, "a");
    const sideB = sideOf(partido.pareja_b, "b");
    if (sideA && sideA === sideB)
      problems.push(`${where}: both sides are the pair ${sideA}.`);

    matches.push({
      id: partido.id,
      fase: partido.fase,
      invalidResult,
      number,
      categoria: partido.categoria,
      stageId: stageId ?? "",
      ...(partido.zona !== undefined ? { zona: partido.zona } : {}),
      ...(partido.fecha !== undefined && partido.hora !== undefined
        ? { scheduledAt: `${partido.fecha}T${partido.hora}` }
        : {}),
      ...(partido.nota !== undefined ? { nota: partido.nota } : {}),
      sets,
      sideA,
      sideB,
    });
  }

  // The finish checks, per category under its own scoring. A result that
  // failed to parse is already reported above, not again as missing.
  for (const { name, scoring } of event.categories) {
    const found = finishProblems(
      {
        parejas: pairs.filter(pair => pair.categoria === name),
        partidos: matches.filter(match => match.categoria === name),
      },
      scoringRuleOf(scoring)
    );
    for (const problem of found) {
      if (problem.kind === "no-pairs")
        problems.push(`${name}: it has no pairs.`);
      else if (problem.kind === "no-matches")
        problems.push(`${name}: it has no matches.`);
      else if (problem.kind === "no-result") {
        if (!problem.match.invalidResult)
          problems.push(`match ${problem.match.id}: it has no result.`);
      } else if (problem.kind === "invalid-result")
        problems.push(`match ${problem.match.id}: its result is not complete.`);
      else if (problem.kind === "no-final")
        problems.push(`${name}: it has no final.`);
      else problems.push(`${name}: it has more than one final.`);
    }
  }

  return { pairs, matches, problems, warnings };
}

/**
 * The import plan: counts, how every sheet name becomes a player, the
 * undecided close names, and every problem that blocks the write. Writes
 * nothing; `buildEventoImportStatements` turns a clean plan into SQL.
 */
export function planEventoImport(
  event: EventoDetails,
  snapshot: EventoSnapshot,
  registry: readonly RegistryPlayer[],
  decisions: readonly PlayerDecision[]
): EventoImportPlan {
  const sheet = readEventoSheet(event, snapshot);
  const players = planPlayers(
    sheet.pairs.flatMap(pair => [pair.jugador_1, pair.jugador_2]),
    registry,
    decisions
  );
  return {
    counts: {
      categories: event.categories.length,
      pairs: sheet.pairs.length,
      matches: sheet.matches.length,
    },
    linked: players.linked,
    created: players.created,
    undecided: players.undecided,
    problems: [...sheet.problems, ...players.problems],
    warnings: sheet.warnings,
  };
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

const sqlNullable = (value: string | undefined) =>
  value === undefined ? "NULL" : sqlString(value);

/** Rows per `INSERT`, so each statement stays far below D1's 100 KB limit. */
const ROWS_PER_STATEMENT = 50;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * The `notice` a freshly inserted evento carries until the last statement
 * of the batch clears it. Every child insert only targets an evento with
 * this notice, so a batch run against a database where the slug already
 * existed inserts nothing at all.
 */
export const IMPORT_MARKER = "__evento-import-pending__";

/**
 * The statements that import the evento, to run as ONE batch (a failure
 * leaves nothing). Idempotent: when the slug already exists, every
 * statement does nothing. New players are inserted first (slug and name
 * only: no club, no category history), then the evento as `finished`, its
 * categories, pairs and matches, found by slug, name and players because
 * integer ids are assigned by each database. A row that finds no player,
 * category or pair gets a NULL that a NOT NULL or CHECK constraint refuses,
 * so the whole batch fails instead of skipping it.
 *
 * Throws an `EventoImportError` while the plan has problems or undecided
 * names.
 */
export function buildEventoImportStatements(
  event: EventoDetails,
  snapshot: EventoSnapshot,
  registry: readonly RegistryPlayer[],
  decisions: readonly PlayerDecision[]
): string[] {
  const plan = planEventoImport(event, snapshot, registry, decisions);
  const blocking = [
    ...plan.problems,
    ...plan.undecided.map(
      ({ name }) =>
        `"${name}" is close to a registry player and needs a decision.`
    ),
  ];
  if (blocking.length > 0) throw new EventoImportError(blocking);

  const { pairs, matches } = readEventoSheet(event, snapshot);
  const slugOf = new Map(
    [...plan.linked, ...plan.created].map(player => [player.name, player.slug])
  );
  const playerSlug = (name: string) => slugOf.get(cleanPlayerName(name))!;
  const pairById = new Map(pairs.map(pair => [pair.id, pair]));

  const slug = sqlString(event.slug);
  const absent = `NOT EXISTS (SELECT 1 FROM unofficial_tournaments WHERE slug = ${slug})`;
  const pending = `t.slug = ${slug} AND t.notice = ${sqlString(IMPORT_MARKER)}`;
  const playerId = (column: string) =>
    `(SELECT id FROM players WHERE slug = ${column})`;
  const categoryId = (column: string) =>
    `(SELECT id FROM unofficial_categories WHERE tournament_id = t.id AND name = ${column})`;
  const insertSelect = (
    head: string,
    select: string,
    rows: readonly string[],
    where: string
  ) =>
    chunk(rows, ROWS_PER_STATEMENT).map(
      part =>
        `${head}\nSELECT ${select}\nFROM (VALUES\n${part.join(",\n")}\n) AS v, unofficial_tournaments AS t\nWHERE ${where};\n`
    );

  const statements: string[] = [];
  statements.push(
    ...chunk(plan.created, ROWS_PER_STATEMENT).map(
      part =>
        `INSERT INTO players (slug, name)\nSELECT column1, column2 FROM (VALUES\n${part
          .map(p => `  (${sqlString(p.slug)}, ${sqlString(p.name)})`)
          .join(",\n")}\n)\nWHERE ${absent};\n`
    )
  );
  statements.push(
    `INSERT INTO unofficial_tournaments (slug, name, club_id, status, notice)\nSELECT ${slug}, ${sqlString(event.name)}, ${sqlString(event.clubId)}, 'finished', ${sqlString(IMPORT_MARKER)}\nWHERE ${absent};\n`
  );
  statements.push(
    ...insertSelect(
      "INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order)",
      "t.id, v.column1, v.column2, v.column3",
      event.categories.map(
        (category, index) =>
          `  (${sqlString(category.name)}, ${sqlString(serializeScoring(category.scoring))}, ${(index + 1) * 10})`
      ),
      pending
    )
  );
  statements.push(
    ...insertSelect(
      "INSERT INTO unofficial_pairs (tournament_id, category_id, zone, player_1_id, player_2_id)",
      `t.id, ${categoryId("v.column1")}, v.column2, ${playerId("v.column3")}, ${playerId("v.column4")}`,
      pairs.map(
        pair =>
          `  (${sqlString(pair.categoria)}, ${sqlNullable(pair.zona)}, ${sqlString(playerSlug(pair.jugador_1))}, ${sqlString(playerSlug(pair.jugador_2))})`
      ),
      pending
    )
  );
  const sideId = (first: string, second: string) =>
    `(SELECT id FROM unofficial_pairs WHERE tournament_id = t.id AND category_id = ${categoryId("v.column1")} AND player_1_id = ${playerId(first)} AND player_2_id = ${playerId(second)})`;
  const sideSlugs = (pairId: string) => {
    const pair = pairById.get(pairId)!;
    return `${sqlString(playerSlug(pair.jugador_1))}, ${sqlString(playerSlug(pair.jugador_2))}`;
  };
  statements.push(
    ...insertSelect(
      "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, note, sets, side_a_pair_id, side_b_pair_id, version)",
      `t.id, ${categoryId("v.column1")}, v.column2, v.column3, v.column4, v.column5, v.column6, v.column7, ${sideId("v.column8", "v.column9")}, ${sideId("v.column10", "v.column11")}, 0`,
      matches.map(
        match =>
          `  (${sqlString(match.categoria)}, ${sqlString(match.stageId)}, ${match.number}, ${sqlNullable(match.zona)}, ${sqlNullable(match.scheduledAt)}, ${sqlNullable(match.nota)}, ${sqlString(JSON.stringify(match.sets))}, ${sideSlugs(match.sideA)}, ${sideSlugs(match.sideB)})`
      ),
      pending
    )
  );
  statements.push(
    `UPDATE unofficial_tournaments SET notice = NULL\nWHERE slug = ${slug} AND notice = ${sqlString(IMPORT_MARKER)};\n`
  );
  return statements;
}

/** `buildEventoImportStatements` as one SQL file for `wrangler d1 execute --file`. */
export function buildEventoImportSql(
  ...args: Parameters<typeof buildEventoImportStatements>
): string {
  return buildEventoImportStatements(...args).join("\n");
}
