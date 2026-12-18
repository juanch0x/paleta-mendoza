import type {
  MatchAdminEntry,
  MatchAdminRepository,
  MatchGuard,
  MatchPairOption,
  MatchStage,
} from "../data/repositories/types";
import { FAKE_CATEGORIES } from "./fake-pairs";

// An in-memory matches store for handler tests: it records every call, can
// fail like a lost connection, can answer a write with a store refusal
// (`conflict`) or a changed tournament (`not-editable`), and keeps the
// version and `updated_by` as the real store does.

export const FAKE_STAGES: MatchStage[] = [
  { id: "grupo", name: "Grupo", sortOrder: 10 },
  { id: "repechaje", name: "Repechaje", sortOrder: 20 },
  { id: "cuartos", name: "Cuartos de final", sortOrder: 30 },
  { id: "semifinal", name: "Semifinal", sortOrder: 40 },
  { id: "final", name: "Final", sortOrder: 50 },
];

/** Tercera has zones A (10, 11) and B (12); Cuarta has no zones. */
export const FAKE_MATCH_PAIRS: MatchPairOption[] = [
  { id: 10, categoryId: "tercera", name: "Ana Díaz / Beto Paz", zone: "A" },
  { id: 11, categoryId: "tercera", name: "Caro Sosa / Dani Gil", zone: "A" },
  { id: 12, categoryId: "tercera", name: "Fede Luna / Gabi Mar", zone: "B" },
  { id: 20, categoryId: "cuarta", name: "Eva Ruiz / Ana Díaz", zone: null },
];

export function fakeMatches(
  initial: MatchAdminEntry[] = [],
  pairs: MatchPairOption[] = FAKE_MATCH_PAIRS
) {
  const rows = initial.map(row => ({ ...row }));
  const calls: string[] = [];
  const written: { id: number; updatedBy: string }[] = [];
  const state: {
    fails: boolean;
    answer?: "conflict" | "not-editable";
    /** Added just before the next write answers, as another user would. */
    meanwhile?: MatchAdminEntry;
    /**
     * How many writes changed the store: its stamp for a finished
     * tournament (issue 30). A test bumps it to play a write in between.
     */
    writes: number;
  } = { fails: false, writes: 0 };
  const stamp = () => `s${state.writes}`;
  /** A finished tournament's write needs the stamp it was checked against. */
  const stale = (write: { finishedStamp?: string }) =>
    write.finishedStamp !== undefined && write.finishedStamp !== stamp();
  const finishedCall = (write: { finishedStamp?: string }) =>
    write.finishedStamp === undefined
      ? ""
      : ` (finished ${write.finishedStamp})`;
  const guard = (call: string) => {
    calls.push(call);
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const forced = () => {
    if (state.meanwhile) {
      rows.push(state.meanwhile);
      state.writes++;
    }
    const answer = state.answer;
    state.answer = undefined;
    state.meanwhile = undefined;
    return answer;
  };
  let clock = 0;
  /** A new `updated_at` for every write, as the real store's clock. */
  const now = () => `2026-12-11T10:00:${String(clock++).padStart(2, "0")}Z`;
  const holds = (row: MatchAdminEntry, guard: MatchGuard) =>
    row.version === guard.expectedVersion &&
    row.updatedAt === guard.expectedUpdatedAt &&
    row.number === guard.expectedNumber;
  /** Another match at that time, as the real store's `timeFree` guard. */
  const timeTaken = (scheduledAt: string | null, exceptId?: number) =>
    scheduledAt !== null &&
    rows.some(row => row.id !== exceptId && row.scheduledAt === scheduledAt);
  const side = (id: number | null) =>
    id === null
      ? null
      : { pairId: id, name: pairs.find(p => p.id === id)?.name ?? "" };

  const repository: MatchAdminRepository = {
    async list(slug) {
      guard(`list ${slug}`);
      return rows.map(row => ({ ...row }));
    },
    async counts(slug) {
      guard(`counts ${slug}`);
      return {
        total: rows.length,
        withoutResult: rows.filter(row => row.sets === null).length,
      };
    },
    async stages() {
      guard("stages");
      return FAKE_STAGES;
    },
    async pairOptions(slug) {
      guard(`pairOptions ${slug}`);
      return pairs;
    },
    async create(match) {
      guard(`create ${match.tournamentSlug}${finishedCall(match)}`);
      const answer = forced();
      if (answer) return answer;
      // Never in a finished tournament (the only kind a stamp is for).
      if (match.finishedStamp !== undefined) return "not-editable";
      if (timeTaken(match.scheduledAt)) return "conflict";
      const id = Math.max(0, ...rows.map(row => row.id)) + 1;
      rows.push({
        id,
        // The next number of the tournament, as the real store's INSERT.
        number: Math.max(0, ...rows.map(row => row.number)) + 1,
        categoryId: match.categoryId,
        stageId: match.stageId,
        zone: match.zone,
        scheduledAt: match.scheduledAt,
        note: match.note,
        sideA: side(match.sideA),
        sideB: side(match.sideB),
        sets: null,
        version: 1,
        updatedAt: now(),
      });
      written.push({ id, updatedBy: match.updatedBy });
      state.writes++;
      return { created: id };
    },
    async update(match) {
      guard(
        `update ${match.tournamentSlug} ${match.id} at ${match.expectedVersion}${finishedCall(match)}`
      );
      const answer = forced();
      if (answer) return answer;
      const row = rows.find(r => r.id === match.id);
      if (!row || !holds(row, match) || stale(match)) return "not-editable";
      if (
        row.scheduledAt !== match.scheduledAt &&
        timeTaken(match.scheduledAt, row.id)
      )
        return "conflict";
      Object.assign(row, {
        categoryId: match.categoryId,
        stageId: match.stageId,
        zone: match.zone,
        scheduledAt: match.scheduledAt,
        note: match.note,
        sideA: side(match.sideA),
        sideB: side(match.sideB),
        ...(match.sets !== undefined && { sets: match.sets }),
        version: row.version + 1,
        updatedAt: now(),
      });
      written.push({ id: row.id, updatedBy: match.updatedBy });
      state.writes++;
      return "updated";
    },
    async delete(match) {
      guard(
        `delete ${match.tournamentSlug} ${match.id} at ${match.expectedVersion}${finishedCall(match)}`
      );
      const index = rows.findIndex(
        r => r.id === match.id && holds(r, match) && r.sets === null
      );
      if (index < 0 || stale(match)) return "not-deletable";
      rows.splice(index, 1);
      state.writes++;
      return "deleted";
    },
    async get(slug, id) {
      guard(`get ${slug} ${id}`);
      const row = rows.find(r => r.id === id);
      if (!row) return undefined;
      return {
        ...row,
        categoryName:
          FAKE_CATEGORIES.find(c => c.id === row.categoryId)?.name ??
          row.categoryId,
        stageName: FAKE_STAGES.find(s => s.id === row.stageId)?.name ?? "",
      };
    },
    async facts(slug) {
      guard(`facts ${slug}`);
      return rows.map(row => ({
        id: row.id,
        number: row.number,
        categoryId: row.categoryId,
        scheduledAt: row.scheduledAt,
        sets: row.sets,
        ready: row.sideA !== null && row.sideB !== null,
      }));
    },
    async finishedState(slug) {
      guard(`finishedState ${slug}`);
      return {
        stamp: stamp(),
        pairs: pairs.map(pair => ({
          id: pair.id,
          categoryId: pair.categoryId,
          zone: pair.zone,
        })),
        matches: rows.map(row => ({
          id: row.id,
          categoryId: row.categoryId,
          stageId: row.stageId,
          zone: row.zone,
          sideA: row.sideA?.pairId ?? null,
          sideB: row.sideB?.pairId ?? null,
          sets: row.sets,
        })),
      };
    },
    async saveResult(result) {
      guard(
        `saveResult ${result.tournamentSlug} ${result.id} at ${result.expectedVersion}${finishedCall(result)}`
      );
      const answer = forced();
      if (answer) return "not-editable";
      const row = rows.find(r => r.id === result.id);
      if (
        !row ||
        !holds(row, result) ||
        !row.sideA ||
        !row.sideB ||
        stale(result)
      )
        return "not-editable";
      Object.assign(row, {
        sets: result.sets.map(([a, b]) => [a, b]),
        note: result.note,
        version: row.version + 1,
        updatedAt: now(),
      });
      written.push({ id: row.id, updatedBy: result.updatedBy });
      state.writes++;
      return "saved";
    },
    async clearResult(match) {
      guard(
        `clearResult ${match.tournamentSlug} ${match.id} at ${match.expectedVersion}`
      );
      const answer = forced();
      if (answer) return "not-editable";
      const row = rows.find(r => r.id === match.id);
      if (!row || !holds(row, match)) return "not-editable";
      Object.assign(row, {
        sets: null,
        version: row.version + 1,
        updatedAt: now(),
      });
      written.push({ id: row.id, updatedBy: match.updatedBy });
      state.writes++;
      return "cleared";
    },
  };
  return { repository, rows, calls, state, written };
}

/** A stored match for tests: Tercera, group A, both sides a definir. */
export const storedMatch = (
  id: number,
  overrides: Partial<MatchAdminEntry> = {}
): MatchAdminEntry => ({
  id,
  number: id,
  categoryId: "tercera",
  stageId: "grupo",
  zone: "A",
  scheduledAt: "2027-02-13T18:30",
  note: null,
  sideA: null,
  sideB: null,
  sets: null,
  version: 1,
  updatedAt: null,
  ...overrides,
});
