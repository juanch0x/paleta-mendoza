import { describe, expect, it } from "vitest";

import type { TournamentKind } from "../../domain/tournament-kind";
import {
  categoryRecord,
  eventoRecord,
  fakeEventos,
} from "../../tests/fake-eventos";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs } from "../../tests/fake-pairs";
import {
  fakeTournaments,
  tournamentRecord,
} from "../../tests/fake-tournaments";
import { eventoCategoryScoringPage } from "./eventos";
import { RESULTS_CONFIRM_FIELDS, resultsWarning } from "./scoring-change";
import { editTournamentScoringPage, type Panel } from "./tournaments";

// The issue 25 scoring save is one flow (./scoring-change.ts) behind two
// handlers: a federation tournament's scoring and an evento category's
// (issue 36). The same scenarios run through each, with two results loaded
// and one set to 21 as the stored scoring.

const ORIGIN = "https://paleta.example.com";
const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const SAME = {
  bestOf: "1",
  target1: "21",
  target2: "",
  target3: "",
  target4: "",
  target5: "",
};
const CHANGED = { ...SAME, target1: "15" };

type Run = (
  method: "GET" | "POST",
  fields?: Record<string, string>
) => Promise<unknown>;

/** Per kind: a draft (or `status`) with two results, how to run its form, and its writes. */
function kindSetup(
  kind: TournamentKind,
  status: "draft" | "in_progress" = "draft"
): { run: Run; writes: () => string[]; base: string } {
  const request = (
    path: string,
    method: string,
    fields: Record<string, string>
  ) =>
    new Request(`${ORIGIN}${path}`, {
      method,
      ...(method === "POST" && { body: new URLSearchParams(fields) }),
    });
  if (kind === "federation") {
    const db = fakeTournaments([
      tournamentRecord("t", {
        status,
        hasResults: true,
        scoring: { bestOf: 1, targets: [21] },
      }),
    ]);
    const matches = fakeMatches([
      storedMatch(1, { sets: [[21, 3]] }),
      storedMatch(2, { sets: [[21, 5]] }),
      storedMatch(3),
    ]);
    const base = "/admin/torneos/t";
    return {
      base,
      writes: () => db.calls.filter(call => call.startsWith("updateScoring")),
      run: (method, fields = {}) =>
        editTournamentScoringPage({
          panel: admin,
          request: request(`${base}/puntuacion`, method, fields),
          slug: "t",
          tournaments: db.repository,
          clubs: { list: async () => [] },
          pairs: fakePairs().repository,
          matches: matches.repository,
          log: () => {},
        }),
    };
  }
  const db = fakeEventos([
    eventoRecord("e", {
      status,
      hasResults: true,
      categories: [categoryRecord(1, { matches: 3, results: 2, pairs: 2 })],
    }),
  ]);
  const base = "/admin/eventos/e/categorias/1";
  return {
    base,
    writes: () => db.calls.filter(call => call === "updateCategoryScoring"),
    run: (method, fields = {}) =>
      eventoCategoryScoringPage({
        panel: admin,
        request: request(`${base}/puntuacion`, method, fields),
        slug: "e",
        categoryId: "1",
        eventos: db.repository,
        clubs: { list: async () => [] },
        log: () => {},
      }),
  };
}

describe.each(["federation", "evento"] as const)(
  "the scoring save of a %s",
  kind => {
    it("warns on GET with the count of results a change deletes", async () => {
      const { run } = kindSetup(kind);

      await expect(run("GET")).resolves.toMatchObject({
        status: 200,
        view: { results: { count: 2 } },
      });
    });

    it("refuses a change without the confirmation, writing nothing", async () => {
      const { run, writes } = kindSetup(kind);

      await expect(run("POST", CHANGED)).resolves.toMatchObject({
        status: 409,
        view: { results: { count: 2, problem: "missing" } },
      });
      expect(writes()).toEqual([]);
    });

    it("refuses a confirmation for another count, writing nothing", async () => {
      const { run, writes } = kindSetup(kind);

      await expect(
        run("POST", {
          ...CHANGED,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "1",
        })
      ).resolves.toMatchObject({
        status: 409,
        view: { results: { count: 2, problem: "changed" } },
      });
      expect(writes()).toEqual([]);
    });

    it("saves and deletes the results once confirmed, with the same notice key", async () => {
      const { run, writes, base } = kindSetup(kind);

      const result = await run("POST", {
        ...CHANGED,
        [RESULTS_CONFIRM_FIELDS.confirm]: "si",
        [RESULTS_CONFIRM_FIELDS.count]: "2",
      });

      expect(result).toEqual({
        kind: "redirect",
        location:
          kind === "federation"
            ? "/admin/torneos/t?resultados-borrados=1"
            : `${base}?resultados-borrados=1`,
      });
      expect(writes()).toHaveLength(1);
    });

    it("writes nothing when the scoring does not change", async () => {
      const { run, writes } = kindSetup(kind);

      await expect(run("POST", SAME)).resolves.toMatchObject({
        kind: "redirect",
      });
      expect(writes()).toEqual([]);
    });

    it("refuses outside a draft with 409 and the reason, writing nothing", async () => {
      const { run, writes } = kindSetup(kind, "in_progress");

      const result = (await run("POST", CHANGED)) as {
        status: number;
        view: { refused: string };
      };

      expect(result.status).toBe(409);
      expect(result.view.refused).toBe(
        `La puntuación solo se cambia mientras el ${kind === "federation" ? "torneo" : "evento"} está en borrador.`
      );
      expect(writes()).toEqual([]);
    });
  }
);

describe("resultsWarning", () => {
  it("names what the results belong to", () => {
    expect(resultsWarning("este torneo").title(1)).toBe(
      "Cambiar la puntuación borra el resultado cargado de este torneo. No se puede deshacer."
    );
    expect(resultsWarning("esta categoría").title(3)).toBe(
      "Cambiar la puntuación borra los 3 resultados cargados de esta categoría. No se puede deshacer."
    );
  });
});
