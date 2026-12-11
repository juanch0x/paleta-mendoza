import { describe, expect, it } from "vitest";

import { TOURNAMENT_STATUSES } from "../db/schema";
import {
  sortForAdmin,
  TOURNAMENT_STATUS_LABELS,
  type TournamentStatus,
} from "./tournament-admin";

describe("the admin's tournament list", () => {
  it("names every stored status in plain words", () => {
    expect(Object.keys(TOURNAMENT_STATUS_LABELS).sort()).toEqual(
      [...TOURNAMENT_STATUSES].sort()
    );
    expect(TOURNAMENT_STATUS_LABELS).toEqual({
      draft: "Borrador",
      in_progress: "En curso",
      finished: "Terminado",
    });
  });

  it("lists the one in progress and the drafts before the finished ones, keeping the order within a status", () => {
    const list = (
      [
        ["a", "finished"],
        ["b", "draft"],
        ["c", "finished"],
        ["d", "in_progress"],
        ["e", "draft"],
      ] as const
    ).map(([slug, status]) => ({ slug, status: status as TournamentStatus }));

    expect(sortForAdmin(list).map(t => t.slug)).toEqual([
      "d",
      "b",
      "e",
      "a",
      "c",
    ]);
  });
});
