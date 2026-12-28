import { normalizePlayerName } from "./player-names";

// The pairs of a tournament as the admin creates and edits them, and as a
// future bulk loader will: pure functions, the input and the current state
// (the registry, the categories, the tournament's pairs) in, errors or a
// cleaned pair out. No request or database object, so a script can reuse
// them. Messages are UI copy (Spanish).
//
// The database repeats the rules as its last guard (`pairs_distinct_players`,
// `pairs_zone`, and the triggers and unordered unique index in
// drizzle/0007_pairs_player_rules.sql), and the composite foreign key from
// `matches` refuses a category change while a match uses the pair.

/** A form field of a pair. */
export type PairField = "categoryId" | "player1" | "player2" | "zone";

export type PairFieldError = { field: PairField; message: string };

/** A registry player as the selector offers them. Players are keyed by slug. */
export type PairPlayer = { slug: string; name: string; clubName?: string };

/** A category a pair may be in. */
export type PairCategory = { id: string; name: string };

/** A pair to write: its category, its players (by slug) and its zone. */
export type PairInput = {
  categoryId: string;
  player1: string;
  player2: string;
  /** One letter or digit, or `null` for no zone. */
  zone: string | null;
};

/** A pair already in the tournament. */
export type ExistingPair = PairInput & {
  id: number;
  /** Whether any match has this pair on a side. */
  usedByMatches: boolean;
  /**
   * Whether a match with a zone (a group match) has this pair on a side
   * and a result: its zone is then fixed, as its results count there.
   */
  zoneHasResults?: boolean;
};

/** What a pair is checked against. */
export type PairState = {
  players: readonly PairPlayer[];
  categories: readonly PairCategory[];
  /** Every pair of the tournament, any category. */
  existingPairs: readonly ExistingPair[];
  /** The pair being edited, when editing (it is among `existingPairs`). */
  editing?: ExistingPair;
  /**
   * Whether a player may be in only one pair of a category: the
   * federation's rule (the default). An evento's player may be in several
   * (issue 37, `ONE_PAIR_PER_PLAYER`).
   */
  onePairPerPlayer?: boolean;
};

export const PAIR_MESSAGES = {
  categoryRequired: "Elegí la categoría de la pareja.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  categoryUsedByMatches:
    "Esta pareja ya juega partidos, así que no se puede cambiar de categoría.",
  playerRequired: (position: 1 | 2) =>
    `Escribí el nombre del jugador ${position} y elegilo de la lista.`,
  playerUnknown: (typed: string) =>
    `No encontramos a «${typed}» en la lista de jugadores. Elegilo de las sugerencias.`,
  // Without a form (a bulk loader passing player slugs): no "elegilo".
  playerMissing: (position: 1 | 2) => `Falta el jugador ${position}.`,
  playerNotInRegistry: (slug: string) =>
    `No hay ningún jugador «${slug}» en el registro de jugadores.`,
  playerAmbiguous: (typed: string) =>
    `Hay más de un jugador que se llama «${typed}». Elegí el que corresponde de las sugerencias.`,
  samePlayer: "Elegí dos jugadores distintos.",
  playerTaken: (name: string, category: string) =>
    `${name} ya está en otra pareja de ${category} en este torneo.`,
  pairTaken: (category: string) =>
    `Esos dos jugadores ya son pareja en ${category} en este torneo.`,
  zoneInvalid: "La zona es una sola letra o un número, por ejemplo A o 1.",
  zoneUsedByResults:
    "Esta pareja ya tiene resultados en partidos de su zona, así que no se puede cambiar de zona.",
} as const;

/** The help under the player selector: nobody creates players from here. */
export const PLAYER_NOT_LISTED =
  "¿No está? Pedile al administrador que lo cargue";

/** A pair's display name, as the public pages derive it from the registry. */
export const pairName = (name1: string, name2: string) => `${name1} / ${name2}`;

/**
 * The text that stands for each player in the selector: the name, with the
 * club when another player has the same name, and the slug when that is
 * still not enough. Every player gets a different label.
 */
export function playerLabels(
  players: readonly PairPlayer[]
): Map<string, string> {
  const count = (keys: string[]) => {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
  };
  const byName = count(players.map(p => normalizePlayerName(p.name)));
  const withClub = (p: PairPlayer) =>
    p.clubName ? `${p.name} (${p.clubName})` : p.name;
  const byClub = count(players.map(p => normalizePlayerName(withClub(p))));

  return new Map(
    players.map(player => {
      if (byName.get(normalizePlayerName(player.name)) === 1)
        return [player.slug, player.name];
      const label = withClub(player);
      if (byClub.get(normalizePlayerName(label)) === 1)
        return [player.slug, label];
      return [player.slug, `${player.name} (${player.slug})`];
    })
  );
}

/**
 * The player a typed text stands for: a selector label, or else a name
 * that only one player has, ignoring accents, case and spacing.
 */
export function resolvePlayer(
  typed: string,
  players: readonly PairPlayer[],
  labels: Map<string, string> = playerLabels(players)
): { slug: string } | { problem: "empty" | "unknown" | "ambiguous" } {
  const needle = normalizePlayerName(typed);
  if (!needle) return { problem: "empty" };
  const byLabel = players.find(
    player => normalizePlayerName(labels.get(player.slug) ?? "") === needle
  );
  if (byLabel) return { slug: byLabel.slug };
  const byName = players.filter(
    player => normalizePlayerName(player.name) === needle
  );
  if (byName.length === 1) return { slug: byName[0].slug };
  return { problem: byName.length ? "ambiguous" : "unknown" };
}

/** A typed zone, cleaned: trimmed and in capitals; empty is no zone. */
export function cleanZone(raw: string): string | null {
  const zone = raw.trim().toUpperCase();
  return zone === "" ? null : zone;
}

const ZONE = /^[A-Z0-9]$/;

/** A pair as typed in the form: players by their selector text. */
export type PairFormInput = {
  categoryId: string;
  player1: string;
  player2: string;
  zone: string;
};

/**
 * Reads a typed pair: resolves the players against the registry (an
 * unresolved player is `""`, with its error) and cleans the zone. The rest
 * is checked by {@link pairProblems}; {@link checkPair} does both.
 */
export function readPair(
  form: PairFormInput,
  players: readonly PairPlayer[]
): { value: PairInput; errors: PairFieldError[] } {
  const labels = playerLabels(players);
  const errors: PairFieldError[] = [];
  const slugOf = (position: 1 | 2) => {
    const field = `player${position}` as const;
    const typed = form[field].trim();
    const resolved = resolvePlayer(typed, players, labels);
    if ("slug" in resolved) return resolved.slug;
    const message =
      resolved.problem === "empty"
        ? PAIR_MESSAGES.playerRequired(position)
        : resolved.problem === "ambiguous"
          ? PAIR_MESSAGES.playerAmbiguous(typed)
          : PAIR_MESSAGES.playerUnknown(typed);
    errors.push({ field, message });
    return "";
  };
  return {
    value: {
      categoryId: form.categoryId.trim(),
      player1: slugOf(1),
      player2: slugOf(2),
      zone: cleanZone(form.zone),
    },
    errors,
  };
}

/**
 * A typed pair checked against the current state: the pair to write, or
 * every field error (at most one per field), in form order.
 */
export function checkPair(
  form: PairFormInput,
  state: PairState
): { ok: true; value: PairInput } | { ok: false; errors: PairFieldError[] } {
  const read = readPair(form, state.players);
  const problems = pairProblems(read.value, state);
  const order: PairField[] = ["categoryId", "player1", "player2", "zone"];
  const errors = order.flatMap(field => {
    const first =
      read.errors.find(e => e.field === field) ??
      problems.find(e => e.field === field);
    return first ? [first] : [];
  });
  return errors.length
    ? { ok: false, errors }
    : { ok: true, value: read.value };
}

const sameTwo = (a: PairInput, b: PairInput) =>
  (a.player1 === b.player1 && a.player2 === b.player2) ||
  (a.player1 === b.player2 && a.player2 === b.player1);

/**
 * What is wrong with writing `input` given the current state; empty when it
 * may be written. Checks: a known category, and on an edit a category
 * change only while no match uses the pair; two different, known players;
 * not the same two players as another pair of the category (in either
 * order); neither player already in another pair of the category, unless
 * `onePairPerPlayer` is off (an evento); a zone of one letter or digit.
 */
export function pairProblems(
  input: PairInput,
  state: PairState
): PairFieldError[] {
  const errors: PairFieldError[] = [];
  const { editing } = state;

  const category = state.categories.find(c => c.id === input.categoryId);
  if (!input.categoryId) {
    errors.push({
      field: "categoryId",
      message: PAIR_MESSAGES.categoryRequired,
    });
  } else if (!category) {
    errors.push({
      field: "categoryId",
      message: PAIR_MESSAGES.categoryUnknown,
    });
  } else if (
    editing?.usedByMatches &&
    editing.categoryId !== input.categoryId
  ) {
    errors.push({
      field: "categoryId",
      message: PAIR_MESSAGES.categoryUsedByMatches,
    });
  }

  const known = new Map(state.players.map(p => [p.slug, p]));
  for (const position of [1, 2] as const) {
    const field = `player${position}` as const;
    if (!input[field]) {
      errors.push({ field, message: PAIR_MESSAGES.playerMissing(position) });
    } else if (!known.has(input[field])) {
      errors.push({
        field,
        message: PAIR_MESSAGES.playerNotInRegistry(input[field]),
      });
    }
  }
  if (input.player1 && input.player1 === input.player2) {
    errors.push({ field: "player2", message: PAIR_MESSAGES.samePlayer });
  }

  if (input.zone !== null && !ZONE.test(input.zone)) {
    errors.push({ field: "zone", message: PAIR_MESSAGES.zoneInvalid });
  } else if (editing?.zoneHasResults && editing.zone !== input.zone) {
    errors.push({ field: "zone", message: PAIR_MESSAGES.zoneUsedByResults });
  }

  // Player clashes only make sense with a category and two players.
  if (!category || errors.some(e => e.field !== "zone")) return errors;

  const others = state.existingPairs.filter(
    pair => pair.categoryId === input.categoryId && pair.id !== editing?.id
  );
  if (others.some(pair => sameTwo(pair, input))) {
    errors.push({
      field: "player1",
      message: PAIR_MESSAGES.pairTaken(category.name),
    });
    return errors;
  }
  if (state.onePairPerPlayer === false) return errors;
  for (const position of [1, 2] as const) {
    const field = `player${position}` as const;
    const slug = input[field];
    if (others.some(pair => pair.player1 === slug || pair.player2 === slug)) {
      errors.push({
        field,
        message: PAIR_MESSAGES.playerTaken(
          known.get(slug)?.name ?? slug,
          category.name
        ),
      });
    }
  }
  return errors;
}

/**
 * The players the selector offers for a pair of `categoryId`: the registry
 * without the players already in another pair of that category (a player
 * may play several categories). When editing, the pair's own players stay.
 */
export function selectablePlayers<T extends PairPlayer>(
  players: readonly T[],
  existingPairs: readonly ExistingPair[],
  categoryId: string,
  editingId?: number,
  onePairPerPlayer = true
): T[] {
  // Where a player may be in several pairs (an evento), every one is offered.
  if (!onePairPerPlayer) return [...players];
  const taken = new Set(
    existingPairs
      .filter(pair => pair.categoryId === categoryId && pair.id !== editingId)
      .flatMap(pair => [pair.player1, pair.player2])
  );
  return players.filter(player => !taken.has(player.slug));
}

/**
 * Whether saving `input` over a pair needs the user to confirm first, and
 * for how many results (owner, 2026-12-11): changing who plays in a pair
 * whose matches already have results moves those results to the new
 * players, so it is written only once the user confirmed that very count.
 * Returns the count to confirm, or `undefined` when the save may go ahead:
 * the players stay the same two (in either order), the pair has no match
 * with a result, or `confirmed` is the current count. A count that changed
 * since the warning (a result loaded meanwhile) asks again.
 */
export function playersChangeToConfirm(
  pair: { player1: string; player2: string; resultCount: number },
  input: Pick<PairInput, "player1" | "player2">,
  confirmed: number | undefined
): number | undefined {
  if (!playersChange(pair, input) || pair.resultCount === 0) return undefined;
  return confirmed === pair.resultCount ? undefined : pair.resultCount;
}

/** Whether `input` puts different players in the pair (order aside). */
export function playersChange(
  pair: Pick<PairInput, "player1" | "player2">,
  input: Pick<PairInput, "player1" | "player2">
): boolean {
  return !sameTwo(
    { ...pair, categoryId: "", zone: null },
    {
      ...input,
      categoryId: "",
      zone: null,
    }
  );
}

/** The posted confirmation count: a whole number, or `undefined`. */
export function readConfirmedCount(raw: string): number | undefined {
  const text = raw.trim();
  return /^[0-9]{1,6}$/.test(text) ? Number(text) : undefined;
}

/** The warning before changing the players of a pair with results. */
export const resultsMoveWarning = (count: number) =>
  count === 1
    ? "Esta pareja ya jugó 1 partido con resultado. Ese resultado va a quedar a nombre de los jugadores nuevos."
    : `Esta pareja ya jugó ${count} partidos con resultado. Esos resultados van a quedar a nombre de los jugadores nuevos.`;
