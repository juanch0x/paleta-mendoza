import { describe, expect, it } from "vitest";

import type { TournamentAdminRecord } from "../../data/repositories/types";
import {
  LIVE_STATUS_MESSAGES,
  NOTICE_MAX_LENGTH,
} from "../../domain/live-status";
import { fakeMatches } from "../../tests/fake-matches";
import { fakePairs } from "../../tests/fake-pairs";
import {
  fakeTournaments,
  tournamentRecord,
  tournamentWrites,
} from "../../tests/fake-tournaments";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  liveStatusRow,
  tournamentLiveStatusPage,
} from "./tournament-live-status";
import {
  tournamentPage,
  type Panel,
  type TournamentPageOptions,
} from "./tournaments";

const ORIGIN = "https://paleta.example.com";
const NOW = new Date("2026-12-17T18:40:00.000Z");

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: {
    id: "u2",
    name: "Operador",
    email: "operador@example.com",
    role: "user",
  },
};

const inProgress = (overrides: Partial<TournamentAdminRecord> = {}) =>
  tournamentRecord("t", {
    status: "in_progress",
    operatorIds: ["u2"],
    ...overrides,
  });

function setup(tournaments: TournamentAdminRecord[]) {
  const db = fakeTournaments(tournaments);
  const logs: string[] = [];
  const options = (
    method: "GET" | "POST",
    form: Record<string, string> = {},
    overrides: Partial<TournamentPageOptions> = {}
  ): TournamentPageOptions => ({
    panel: operator,
    request: new Request(`${ORIGIN}/admin/torneos/t/demora`, {
      method,
      ...(method === "POST" && { body: new URLSearchParams(form) }),
    }),
    slug: "t",
    tournaments: db.repository,
    clubs: { list: async () => [] },
    pairs: fakePairs().repository,
    matches: fakeMatches().repository,
    now: NOW,
    log: message => logs.push(message),
    ...overrides,
  });
  const row = () => db.rows.get("t");
  return { db, options, logs, row };
}

describe("tournamentLiveStatusPage", () => {
  it("draws the form with the saved delay and notice", async () => {
    const { db, options } = setup([
      inProgress({
        delayMinutes: 20,
        notice: "Cancha 2 sin luz",
        noticeUpdatedAt: "2026-12-17T18:00:00.000Z",
      }),
    ]);

    await expect(tournamentLiveStatusPage(options("GET"))).resolves.toEqual({
      kind: "render",
      status: 200,
      view: {
        tournamentName: "Torneo t",
        values: { delay: "20", notice: "Cancha 2 sin luz" },
        errors: [],
        hasNotice: true,
      },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });

  it("starts empty with no delay or notice, and offers no Borrar aviso", async () => {
    const { options } = setup([inProgress()]);

    await expect(
      tournamentLiveStatusPage(options("GET"))
    ).resolves.toMatchObject({
      view: { values: { delay: "", notice: "" }, hasNotice: false },
    });
  });

  it("lets an assigned operator set a 20-minute delay and goes back to the tournament with a fixed notice", async () => {
    const { db, options, row, logs } = setup([inProgress()]);

    const result = await tournamentLiveStatusPage(
      options("POST", { demora: "20", aviso: "" })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?demora-guardada=1",
    });
    expect(row()).toMatchObject({
      delayMinutes: 20,
      notice: null,
      noticeUpdatedAt: null,
    });
    expect(tournamentWrites(db.calls)).toEqual([
      "updateLiveStatus t (20 min, no notice)",
    ]);
    expect(logs).toEqual([
      "Tournaments admin: delay and notice saved slug=t user=u2",
    ]);
  });

  it("lets the admin set them too", async () => {
    const { options, row } = setup([inProgress({ operatorIds: [] })]);

    await tournamentLiveStatusPage(
      options("POST", { demora: "15", aviso: "Llueve" }, { panel: admin })
    );

    expect(row()).toMatchObject({ delayMinutes: 15, notice: "Llueve" });
  });

  it.each([
    ["0", "0"],
    ["empty", ""],
  ])("removes the delay with %s", async (_, delay) => {
    const { options, row } = setup([inProgress({ delayMinutes: 20 })]);

    const result = await tournamentLiveStatusPage(
      options("POST", { demora: delay, aviso: "" })
    );

    expect(row()?.delayMinutes).toBeNull();
    // Nothing left to show: the notice says so.
    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?demora-sin-aviso=1",
    });
  });

  it.each([
    ["a negative", "-5"],
    ["a non-numeric", "veinte"],
    ["a decimal", "2.5"],
  ])(
    "refuses %s delay, keeping what was typed and writing nothing",
    async (_, delay) => {
      const { db, options } = setup([inProgress({ delayMinutes: 10 })]);

      const result = await tournamentLiveStatusPage(
        options("POST", { demora: delay, aviso: "Llueve" })
      );

      expect(result).toEqual({
        kind: "render",
        status: 422,
        view: {
          tournamentName: "Torneo t",
          values: { delay, notice: "Llueve" },
          errors: [
            { field: "delay", message: LIVE_STATUS_MESSAGES.delayNotWhole },
          ],
          hasNotice: false,
        },
      });
      expect(tournamentWrites(db.calls)).toEqual([]);
    }
  );

  it("saves a notice with the current time", async () => {
    const { options, row } = setup([inProgress()]);

    await tournamentLiveStatusPage(
      options("POST", { demora: "", aviso: "Cancha 2 sin luz" })
    );

    expect(row()).toMatchObject({
      delayMinutes: null,
      notice: "Cancha 2 sin luz",
      noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
    });
  });

  it("keeps the notice time when only the delay changes", async () => {
    const stored = "2026-12-17T15:00:00.000Z";
    // Otherwise a stamp of `now` would pass too.
    expect(NOW.toISOString()).not.toBe(stored);
    const { options, row } = setup([
      inProgress({ notice: "Llueve", noticeUpdatedAt: stored }),
    ]);

    await tournamentLiveStatusPage(
      options("POST", { demora: "30", aviso: "Llueve" })
    );

    expect(row()).toMatchObject({ delayMinutes: 30, noticeUpdatedAt: stored });
  });

  it("refuses a notice over the length cap, keeping what was typed and writing nothing", async () => {
    const { db, options } = setup([inProgress()]);
    const long = "a".repeat(NOTICE_MAX_LENGTH + 1);

    const result = await tournamentLiveStatusPage(
      options("POST", { demora: "20", aviso: long })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { delay: "20", notice: long },
        errors: [
          { field: "notice", message: LIVE_STATUS_MESSAGES.noticeTooLong },
        ],
      },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });

  it("never puts the typed text in the redirect", async () => {
    const { options } = setup([inProgress()]);

    const result = await tournamentLiveStatusPage(
      options("POST", { demora: "5", aviso: "<script>alert(1)</script>" })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?demora-guardada=1",
    });
  });

  it("Borrar aviso clears the notice and its time, keeping the delay", async () => {
    const { db, options, row } = setup([
      inProgress({
        delayMinutes: 20,
        notice: "Llueve",
        noticeUpdatedAt: "2026-12-17T15:00:00.000Z",
      }),
    ]);

    const result = await tournamentLiveStatusPage(
      options("POST", { accion: "borrar-aviso", demora: "99", aviso: "x" })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?aviso-borrado=1",
    });
    expect(row()).toMatchObject({
      delayMinutes: 20,
      notice: null,
      noticeUpdatedAt: null,
    });
    expect(tournamentWrites(db.calls)).toEqual(["clearNotice t"]);
  });

  describe("outside in progress", () => {
    it.each([
      ["draft", PERMISSION_REASONS.notInProgress],
      ["finished", PERMISSION_REASONS.finished],
    ] as const)(
      "refuses the admin in %s, on GET and POST, writing nothing",
      async (status, reason) => {
        const { db, options } = setup([tournamentRecord("t", { status })]);

        for (const method of ["GET", "POST"] as const) {
          await expect(
            tournamentLiveStatusPage(
              options(method, { demora: "20" }, { panel: admin })
            )
          ).resolves.toEqual({
            kind: "render",
            status: 409,
            view: { tournamentName: "Torneo t", refused: reason },
          });
          await expect(
            tournamentLiveStatusPage(
              options(method, { accion: "borrar-aviso" }, { panel: admin })
            )
          ).resolves.toMatchObject({ status: 409 });
        }
        expect(tournamentWrites(db.calls)).toEqual([]);
      }
    );

    it("refuses an assigned operator in a draft with the reason", async () => {
      const { db, options } = setup([
        tournamentRecord("t", { status: "draft", operatorIds: ["u2"] }),
      ]);

      await expect(
        tournamentLiveStatusPage(options("POST", { demora: "20" }))
      ).resolves.toMatchObject({
        status: 409,
        view: { refused: PERMISSION_REASONS.notInProgress },
      });
      expect(tournamentWrites(db.calls)).toEqual([]);
    });

    it("answers 403 to an assigned operator once the tournament finished", async () => {
      const { db, options } = setup([
        tournamentRecord("t", { status: "finished", operatorIds: ["u2"] }),
      ]);

      await expect(
        tournamentLiveStatusPage(options("POST", { demora: "20" }))
      ).resolves.toEqual({ kind: "forbidden" });
      expect(tournamentWrites(db.calls)).toEqual([]);
    });
  });

  describe("who may", () => {
    it.each(["GET", "POST"] as const)(
      "answers 403 on %s to an operator not assigned to the tournament, after the one read that holds the assignment",
      async method => {
        const { db, options } = setup([inProgress({ operatorIds: ["otro"] })]);

        await expect(
          tournamentLiveStatusPage(options(method, { demora: "20" }))
        ).resolves.toEqual({ kind: "forbidden" });
        expect(db.calls).toEqual(["get t"]);
      }
    );

    it("answers an operator the same 403 for an unknown slug, and the admin a 404", async () => {
      const { db, options } = setup([]);

      await expect(
        tournamentLiveStatusPage(options("POST", { demora: "20" }))
      ).resolves.toEqual({ kind: "forbidden" });
      await expect(
        tournamentLiveStatusPage(
          options("POST", { demora: "20" }, { panel: admin })
        )
      ).resolves.toEqual({ kind: "not-found" });
      expect(tournamentWrites(db.calls)).toEqual([]);
    });

    it.each([
      ["no signed-in user", undefined],
      [
        "a user with no panel role",
        {
          role: "operator",
          user: { id: "u3", name: "X", email: "x@example.com", role: "user2" },
        } as unknown as Panel,
      ],
    ])("refuses %s before reading anything", async (_, panel) => {
      const { db, options } = setup([inProgress()]);

      await expect(
        tournamentLiveStatusPage(options("POST", { demora: "20" }, { panel }))
      ).resolves.toEqual({ kind: "forbidden" });
      expect(db.calls).toEqual([]);
    });
  });

  describe("when the write does not land", () => {
    it("says the tournament stopped being in progress, keeping what was typed", async () => {
      const { db, options } = setup([inProgress()]);
      db.state.answer = "not-in-progress";

      await expect(
        tournamentLiveStatusPage(
          options("POST", { demora: "20", aviso: "Llueve" })
        )
      ).resolves.toMatchObject({
        kind: "render",
        status: 409,
        view: {
          values: { delay: "20", notice: "Llueve" },
          failure: "changed",
        },
      });
    });

    it("says it could not save when the store fails, keeping what was typed", async () => {
      const { db, options, logs } = setup([inProgress()]);
      const tournaments = {
        ...db.repository,
        updateLiveStatus: async () => {
          throw new Error("D1_ERROR: network connection lost");
        },
      };

      await expect(
        tournamentLiveStatusPage(
          options("POST", { demora: "20", aviso: "Llueve" }, { tournaments })
        )
      ).resolves.toMatchObject({
        kind: "render",
        status: 503,
        view: {
          values: { delay: "20", notice: "Llueve" },
          failure: "save",
        },
      });
      expect(logs).toEqual([
        "Tournaments admin: delay and notice failed (Error).",
      ]);
    });
  });
});

describe("the tournament screen's Demora y aviso row", () => {
  it.each([
    ["the admin", admin],
    ["an assigned operator", operator],
  ])("is shown to %s while in progress, with the state", async (_, panel) => {
    const { options } = setup([
      inProgress({ delayMinutes: 20, notice: "Cancha 2 sin luz" }),
    ]);

    const result = await tournamentPage(options("GET", {}, { panel }));

    expect(result).toMatchObject({
      kind: "render",
      view: {
        liveStatus: {
          href: "/admin/torneos/t/demora",
          summary: "Demora: 20 min · Aviso: Cancha 2 sin luz",
        },
      },
    });
  });

  it("says when there is neither", () => {
    expect(liveStatusRow(operator, inProgress())).toEqual({
      href: "/admin/torneos/t/demora",
      summary: "Sin demora ni aviso",
    });
  });

  it.each(["draft", "finished"] as const)(
    "is not shown in %s",
    async status => {
      const { options } = setup([tournamentRecord("t", { status })]);

      const result = await tournamentPage(options("GET", {}, { panel: admin }));

      expect(result.kind === "render" && result.view).not.toHaveProperty(
        "liveStatus"
      );
    }
  );
});
