import type {
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../data/repositories/types";

// An in-memory tournaments table for handler tests: it records every call,
// can fail like a lost connection, and keeps the status rules of the real
// store's guarded writes (only a draft changes its scoring or starts, one
// tournament in progress at a time, only one in progress finishes or goes
// back to draft). A test can force the next lifecycle write's answer
// (`state.answer`), as a change by someone else between the page's check
// and the write would, and apply that change (`state.meanwhile`). The
// assigned operators live in each row's `operatorIds`, with the store's
// rules: never twice, and no change once the tournament finished.

/** A tournament as the admin reads it, a draft with the federation scoring. */
export const tournamentRecord = (
  slug: string,
  overrides: Partial<TournamentAdminRecord> = {}
): TournamentAdminRecord => ({
  slug,
  name: `Torneo ${slug}`,
  clubId: "regatas",
  clubName: "Regatas",
  status: "draft",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
  ...overrides,
});

export function fakeTournaments(
  initial: TournamentAdminRecord[],
  clubName: (clubId: string) => string = () => "Regatas"
) {
  const rows = new Map(initial.map(row => [row.slug, { ...row }]));
  const calls: string[] = [];
  const state: {
    fails: boolean;
    /** The next lifecycle or scoring write's refusal, whatever the rows say. */
    answer?: string;
    /** Applied to the rows just before that forced answer. */
    meanwhile?: () => void;
  } = { fails: false };
  const guard = (call: string) => {
    calls.push(call);
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  /** The forced answer, if any, after its change by someone else. */
  const forced = <T extends string>(): T | undefined => {
    const answer = state.answer as T | undefined;
    if (answer !== undefined) state.meanwhile?.();
    state.answer = undefined;
    state.meanwhile = undefined;
    return answer;
  };
  const inProgress = () =>
    [...rows.values()].find(row => row.status === "in_progress");

  const entry = (row: TournamentAdminRecord) => ({
    slug: row.slug,
    name: row.name,
    clubId: row.clubId,
    clubName: row.clubName,
    status: row.status,
    delayMinutes: row.delayMinutes,
    notice: row.notice,
  });

  const repository: TournamentAdminRepository = {
    async list() {
      guard("list");
      return [...rows.values()].reverse().map(entry);
    },
    async listAssignedTo(userId) {
      guard(`listAssignedTo ${userId}`);
      return [...rows.values()]
        .reverse()
        .filter(
          row => row.status !== "finished" && row.operatorIds.includes(userId)
        )
        .map(entry);
    },
    async slugs() {
      guard("slugs");
      return [...rows.keys()];
    },
    async get(slug) {
      guard(`get ${slug}`);
      const row = rows.get(slug);
      return row && { ...row, operatorIds: [...row.operatorIds] };
    },
    async assignOperator({ slug, userId }) {
      guard(`assignOperator ${slug} ${userId}`);
      const row = rows.get(slug);
      if (!row || row.status === "finished") return "not-assigned";
      if (row.operatorIds.includes(userId)) return "not-assigned";
      row.operatorIds = [...row.operatorIds, userId];
      return "assigned";
    },
    async removeOperator({ slug, userId }) {
      guard(`removeOperator ${slug} ${userId}`);
      const row = rows.get(slug);
      if (!row || row.status === "finished") return "not-removed";
      if (!row.operatorIds.includes(userId)) return "not-removed";
      row.operatorIds = row.operatorIds.filter(id => id !== userId);
      return "removed";
    },
    async create(tournament) {
      guard(`create ${tournament.slug}`);
      if (rows.has(tournament.slug)) return "duplicate";
      rows.set(tournament.slug, {
        ...tournament,
        clubName: clubName(tournament.clubId),
        status: "draft",
        hasResults: false,
        operatorIds: [],
        delayMinutes: null,
        notice: null,
        noticeUpdatedAt: null,
      });
      return "created";
    },
    async updateDetails(tournament) {
      guard(`updateDetails ${tournament.slug}`);
      const row = rows.get(tournament.slug);
      if (!row || row.status === "finished") return "not-editable";
      rows.set(tournament.slug, { ...row, ...tournament });
      return "updated";
    },
    async updateScoring(tournament) {
      guard(
        `updateScoring ${tournament.slug} (${tournament.expectedResults} results, by ${tournament.updatedBy})`
      );
      const answer = forced<"not-editable">();
      if (answer) return answer;
      const row = rows.get(tournament.slug);
      if (!row || row.status !== "draft") return "not-editable";
      // Results the admin did not confirm stop it; confirmed ones that are
      // already gone do not (nothing is deleted then).
      if (row.hasResults && tournament.expectedResults === 0)
        return "not-editable";
      rows.set(tournament.slug, {
        ...row,
        scoring: tournament.scoring,
        hasResults: false,
      });
      return { deleted: row.hasResults ? tournament.expectedResults : 0 };
    },
    async inProgress() {
      guard("inProgress");
      const row = inProgress();
      return row && { slug: row.slug, name: row.name };
    },
    async start(slug) {
      guard(`start ${slug}`);
      const answer = forced<"started" | "not-startable" | "busy">();
      if (answer) return answer;
      const row = rows.get(slug);
      if (!row || row.status !== "draft") return "not-startable";
      if (inProgress()) return "busy";
      rows.set(slug, { ...row, status: "in_progress" });
      return "started";
    },
    async finish(slug) {
      guard(`finish ${slug}`);
      const answer = forced<"finished" | "not-finishable">();
      if (answer) return answer;
      const row = rows.get(slug);
      if (!row || row.status !== "in_progress") return "not-finishable";
      rows.set(slug, {
        ...row,
        status: "finished",
        delayMinutes: null,
        notice: null,
        noticeUpdatedAt: null,
      });
      return "finished";
    },
    async returnToDraft(slug) {
      guard(`returnToDraft ${slug}`);
      const answer = forced<"returned" | "not-in-progress">();
      if (answer) return answer;
      const row = rows.get(slug);
      if (!row || row.status !== "in_progress") return "not-in-progress";
      rows.set(slug, {
        ...row,
        status: "draft",
        delayMinutes: null,
        notice: null,
        noticeUpdatedAt: null,
      });
      return "returned";
    },
    async updateLiveStatus(tournament) {
      guard(
        `updateLiveStatus ${tournament.slug} (${tournament.delayMinutes} min, ${tournament.notice === null ? "no notice" : "notice"})`
      );
      const answer = forced<"updated" | "not-in-progress">();
      if (answer) return answer;
      const row = rows.get(tournament.slug);
      if (!row || row.status !== "in_progress") return "not-in-progress";
      rows.set(tournament.slug, {
        ...row,
        delayMinutes: tournament.delayMinutes,
        notice: tournament.notice,
        noticeUpdatedAt: tournament.noticeUpdatedAt,
      });
      return "updated";
    },
    async clearNotice(slug) {
      guard(`clearNotice ${slug}`);
      const answer = forced<"cleared" | "not-in-progress">();
      if (answer) return answer;
      const row = rows.get(slug);
      if (!row || row.status !== "in_progress") return "not-in-progress";
      rows.set(slug, { ...row, notice: null, noticeUpdatedAt: null });
      return "cleared";
    },
  };
  return { repository, rows, calls, state };
}

/** The calls that write. */
export const tournamentWrites = (calls: readonly string[]) =>
  calls.filter(call =>
    /^(create|update\w*|clearNotice|start|finish|returnToDraft|assignOperator|removeOperator)\b/.test(
      call
    )
  );
