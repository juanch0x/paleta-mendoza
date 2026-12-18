import type {
  Category,
  PairAdminEntry,
  PairAdminRepository,
  PairPlayerOption,
} from "../data/repositories/types";

// An in-memory pairs store for handler tests: it records every call, can
// fail like a lost connection, and can answer a write with a store
// refusal (`conflict`) or a changed tournament (`not-editable`).

export const FAKE_CATEGORIES: Category[] = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
];

export const FAKE_PLAYERS: PairPlayerOption[] = [
  { slug: "ana-diaz", name: "Ana Díaz" },
  { slug: "beto-paz", name: "Beto Paz" },
  { slug: "caro-sosa", name: "Caro Sosa" },
  { slug: "dani-gil", name: "Dani Gil" },
  { slug: "eva-ruiz", name: "Eva Ruiz" },
];

export function fakePairs(
  initial: PairAdminEntry[] = [],
  /**
   * The stamp of a finished tournament as the store sees it now (issue
   * 30): a write with another `finishedStamp` changes nothing. Tests pass
   * the matches store's, which reads the pairs for the checks.
   */
  stampNow?: () => string
) {
  const rows = initial.map(row => ({ ...row }));
  const calls: string[] = [];
  const state: {
    fails: boolean;
    answer?: "conflict" | "not-editable";
    /** Added just before the next write answers, as another user would. */
    meanwhile?: PairAdminEntry;
  } = { fails: false };
  const guard = (call: string) => {
    calls.push(call);
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const nameOf = (slug: string) => ({
    slug,
    name: FAKE_PLAYERS.find(p => p.slug === slug)?.name ?? slug,
  });
  const stale = (write: { finishedStamp?: string }) =>
    write.finishedStamp !== undefined &&
    stampNow !== undefined &&
    write.finishedStamp !== stampNow();
  const finishedCall = (write: { finishedStamp?: string }) =>
    write.finishedStamp === undefined
      ? ""
      : ` (finished ${write.finishedStamp})`;
  const forced = () => {
    if (state.meanwhile) rows.push(state.meanwhile);
    const answer = state.answer;
    state.answer = undefined;
    state.meanwhile = undefined;
    return answer;
  };

  const repository: PairAdminRepository = {
    async list(slug, categoryId) {
      guard(`list ${slug}${categoryId ? ` ${categoryId}` : ""}`);
      return rows
        .filter(row => !categoryId || row.categoryId === categoryId)
        .map(row => ({ ...row }));
    },
    async categoryCounts(slug) {
      guard(`categoryCounts ${slug}`);
      const counts = new Map<string, number>();
      for (const row of rows)
        counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
      return [...counts].map(([categoryId, count]) => ({ categoryId, count }));
    },
    async players() {
      guard("players");
      return FAKE_PLAYERS;
    },
    async categories() {
      guard("categories");
      return FAKE_CATEGORIES;
    },
    async create(pair) {
      guard(
        `create ${pair.tournamentSlug}${pair.onlyInDraft ? " (only in draft)" : ""}${finishedCall(pair)}`
      );
      const answer = forced();
      if (answer) return answer;
      if (stale(pair)) return "not-editable";
      rows.push({
        id: Math.max(0, ...rows.map(row => row.id)) + 1,
        categoryId: pair.categoryId,
        zone: pair.zone,
        player1: nameOf(pair.player1),
        player2: nameOf(pair.player2),
        usedByMatches: false,
        resultCount: 0,
      });
      return "created";
    },
    async update(pair) {
      guard(
        `update ${pair.tournamentSlug} ${pair.id}${
          pair.expectedResults === undefined
            ? ""
            : ` expecting ${pair.expectedResults}`
        }${pair.onlyInDraft ? " (only in draft)" : ""}${finishedCall(pair)}`
      );
      const answer = forced();
      if (answer) return answer === "not-editable" ? answer : "conflict";
      const row = rows.find(r => r.id === pair.id);
      if (!row || stale(pair)) return "not-editable";
      if (
        pair.expectedResults !== undefined &&
        pair.expectedResults !== row.resultCount
      )
        return "not-editable";
      // As the real statement: the category while matches use the pair,
      // the zone while its group matches have results.
      if (
        (row.usedByMatches && row.categoryId !== pair.categoryId) ||
        (row.zoneHasResults && row.zone !== pair.zone)
      )
        return "not-editable";
      Object.assign(row, {
        categoryId: pair.categoryId,
        zone: pair.zone,
        player1: nameOf(pair.player1),
        player2: nameOf(pair.player2),
      });
      return "updated";
    },
  };
  return { repository, rows, calls, state };
}

/** A stored pair for tests. */
export const storedPair = (
  id: number,
  player1: string,
  player2: string,
  overrides: Partial<PairAdminEntry> = {}
): PairAdminEntry => ({
  id,
  categoryId: "tercera",
  zone: null,
  player1: {
    slug: player1,
    name: FAKE_PLAYERS.find(p => p.slug === player1)?.name ?? player1,
  },
  player2: {
    slug: player2,
    name: FAKE_PLAYERS.find(p => p.slug === player2)?.name ?? player2,
  },
  usedByMatches: false,
  resultCount: 0,
  ...overrides,
});
