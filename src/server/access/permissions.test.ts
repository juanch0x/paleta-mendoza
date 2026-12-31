import { describe, expect, it } from "vitest";

import { forKind } from "../../domain/tournament-kind";
import {
  buttonState,
  can,
  finishedNote,
  pairWritesNeedDraft,
  panelRole,
  PERMISSION_REASONS,
  type ActingUser,
  type PanelAction,
  type PanelSection,
  type PermissionContext,
  type TournamentFacts,
  type TournamentStatus,
  tournamentLock,
} from "./permissions";

const admin = { id: "u1", role: "admin" };
const operator = { id: "u2", role: "user" };

const open = (section: PanelSection) =>
  ({ type: "open-section", section }) as const;

describe("panelRole", () => {
  it.each([
    ["admin", "admin"],
    ["user", "operator"],
    ["user,admin", "admin"],
  ])("maps the stored role %s to %s", (stored, role) => {
    expect(panelRole(stored)).toBe(role);
  });

  it.each([null, undefined, "", "superadmin"])(
    "gives %s no panel role",
    stored => {
      expect(panelRole(stored)).toBeUndefined();
    }
  );
});

describe("can open a panel section", () => {
  const sections: PanelSection[] = [
    "home",
    "tournaments",
    "clubs",
    "players",
    "operators",
    "eventos",
    "more",
  ];

  it.each(sections)("lets the admin open %s", section => {
    expect(can(admin, open(section))).toEqual({ allowed: true });
  });

  it.each(["home", "tournaments", "eventos", "more"] as const)(
    "lets an operator open %s",
    section => {
      expect(can(operator, open(section))).toEqual({ allowed: true });
    }
  );

  it.each(["clubs", "players", "operators"] as const)(
    "never lets an operator open %s, with the reason",
    section => {
      expect(can(operator, open(section))).toEqual({
        allowed: false,
        kind: "never",
        reason: PERMISSION_REASONS.adminOnly,
      });
    }
  );

  it.each(sections)(
    "never lets a user with an unknown role open %s",
    section => {
      expect(can({ id: "u3", role: "superadmin" }, open(section))).toEqual({
        allowed: false,
        kind: "never",
        reason: PERMISSION_REASONS.noPanel,
      });
      expect(can({ id: "u4", role: null }, open(section)).allowed).toBe(false);
    }
  );
});

describe("can act on tournaments", () => {
  const facts = (
    status: TournamentFacts["status"],
    hasResults = false
  ): PermissionContext => ({
    tournament: { status, hasResults, operatorIds: [] },
  });

  const actions = [
    "view-tournament-list",
    "view-tournament",
    "create-tournament",
    "edit-tournament-details",
    "edit-tournament-scoring",
    "assign-operators",
    "edit-delay-and-notice",
    "add-pair",
    "edit-pair",
    "add-match",
    "edit-match",
    "delete-match",
    "enter-result",
  ] as const satisfies readonly PanelAction["type"][];

  it.each(["view-tournament-list", "create-tournament"] as const)(
    "lets the admin %s",
    type => {
      expect(can(admin, { type })).toEqual({ allowed: true });
    }
  );

  it.each(["draft", "in_progress", "finished"] as const)(
    "lets the admin open a tournament in %s, assigned or not",
    status => {
      expect(can(admin, { type: "view-tournament" }, facts(status))).toEqual({
        allowed: true,
      });
    }
  );

  it.each(["draft", "in_progress"] as const)(
    "lets the admin assign operators to a tournament in %s",
    status => {
      expect(can(admin, { type: "assign-operators" }, facts(status))).toEqual({
        allowed: true,
      });
    }
  );

  it("disables assigning operators to a finished tournament, with the reason", () => {
    expect(can(admin, { type: "assign-operators" }, facts("finished"))).toEqual(
      {
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finishedSettings,
      }
    );
  });

  it("lets the admin set the delay and notice only while in progress", () => {
    expect(
      can(admin, { type: "edit-delay-and-notice" }, facts("in_progress"))
    ).toEqual({ allowed: true });
    expect(
      can(admin, { type: "edit-delay-and-notice" }, facts("draft"))
    ).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.notInProgress,
    });
  });

  it.each(["draft", "in_progress"] as const)(
    "lets the admin edit the name and club of a tournament in %s",
    status => {
      expect(
        can(admin, { type: "edit-tournament-details" }, facts(status, true))
      ).toEqual({ allowed: true });
    }
  );

  it.each([
    ["add-pair", "draft"],
    ["add-pair", "in_progress"],
    ["edit-pair", "draft"],
    ["edit-pair", "in_progress"],
  ] as const)("lets the admin %s in a tournament in %s", (type, status) => {
    expect(can(admin, { type }, facts(status, true))).toEqual({
      allowed: true,
    });
  });

  it.each(["add-pair", "edit-pair"] as const)(
    "lets the admin %s in a finished tournament, to correct it (issue 30)",
    type => {
      expect(can(admin, { type }, facts("finished", true))).toEqual({
        allowed: true,
      });
    }
  );

  it.each([
    ["add-match", "draft"],
    ["add-match", "in_progress"],
    ["edit-match", "draft"],
    ["edit-match", "in_progress"],
    ["enter-result", "draft"],
    ["enter-result", "in_progress"],
  ] as const)("lets the admin %s in a tournament in %s", (type, status) => {
    expect(can(admin, { type }, facts(status, true))).toEqual({
      allowed: true,
    });
  });

  it.each(["draft", "in_progress"] as const)(
    "lets the admin delete a match without a result in a tournament in %s",
    status => {
      expect(
        can(
          admin,
          { type: "delete-match" },
          { ...facts(status, true), match: { hasResult: false } }
        )
      ).toEqual({ allowed: true });
    }
  );

  it("disables deleting a match with a result, with the reason", () => {
    expect(
      can(
        admin,
        { type: "delete-match" },
        { ...facts("draft", true), match: { hasResult: true } }
      )
    ).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.matchHasResult,
    });
  });

  it("refuses deleting a match without its facts (fails closed)", () => {
    expect(can(admin, { type: "delete-match" }, facts("draft"))).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.unknownMatch,
    });
  });

  describe("a finished tournament (issue 30)", () => {
    const finished = { ...facts("finished", true) };

    it.each(["edit-match", "enter-result"] as const)(
      "lets the admin %s, to correct it",
      type => {
        expect(can(admin, { type }, finished)).toEqual({ allowed: true });
      }
    );

    it("lets the admin delete a match only while it has no result", () => {
      expect(
        can(
          admin,
          { type: "delete-match" },
          { ...finished, match: { hasResult: false } }
        )
      ).toEqual({ allowed: true });
      expect(
        can(
          admin,
          { type: "delete-match" },
          { ...finished, match: { hasResult: true } }
        )
      ).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.matchHasResult,
      });
    });

    it("disables adding a match: a new match has no result", () => {
      expect(can(admin, { type: "add-match" }, finished)).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finishedNoNewMatch,
      });
    });

    it("disables clearing a result, which would fail the finish checks", () => {
      expect(can(admin, { type: "clear-result" }, finished)).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finishedKeepsResult,
      });
    });

    it.each(["draft", "in_progress"] as const)(
      "lets the admin clear a result in %s",
      status => {
        expect(
          can(admin, { type: "clear-result" }, facts(status, true))
        ).toEqual({ allowed: true });
      }
    );

    it("keeps no lock for the admin, only the note, and the lock for anyone else", () => {
      expect(
        tournamentLock({ status: "finished" }, "federation", "admin")
      ).toBeUndefined();
      expect(
        tournamentLock({ status: "finished" }, "federation", "operator")
      ).toBe(PERMISSION_REASONS.finished);
      expect(tournamentLock({ status: "finished" }, "federation")).toBe(
        PERMISSION_REASONS.finished
      );
      expect(finishedNote({ status: "finished" }, "federation", "admin")).toBe(
        PERMISSION_REASONS.finishedCorrections
      );
      expect(
        finishedNote({ status: "finished" }, "federation", "operator")
      ).toBeUndefined();
      expect(
        finishedNote({ status: "in_progress" }, "federation", "admin")
      ).toBeUndefined();
    });

    it("lets the admin correct a finished evento as a torneo, and locks it for anyone else (issue 39)", () => {
      expect(
        tournamentLock({ status: "finished" }, "evento", "admin")
      ).toBeUndefined();
      expect(tournamentLock({ status: "finished" }, "evento", "operator")).toBe(
        "Este evento terminó. Ya no se puede editar."
      );
      // The torneo's wording stays as it was.
      expect(
        tournamentLock({ status: "finished" }, "federation", "operator")
      ).toBe(PERMISSION_REASONS.finished);
      expect(finishedNote({ status: "finished" }, "evento", "admin")).toBe(
        PERMISSION_REASONS.finishedCorrections
      );
      const finished = {
        kind: "evento" as const,
        tournament: {
          status: "finished" as const,
          hasResults: true,
          operatorIds: [],
        },
      };
      // An assigned operator never edits a finished evento: a 403.
      expect(
        can(
          operator,
          { type: "enter-result" },
          {
            ...finished,
            tournament: { ...finished.tournament, operatorIds: [operator.id] },
          }
        )
      ).toEqual({
        allowed: false,
        kind: "never",
        reason: "Este evento terminó. Ya no se puede editar.",
      });
      const admin = { role: "admin", id: "u1" };
      for (const type of [
        "enter-result",
        "edit-match",
        "edit-pair",
        "add-pair",
      ] as const) {
        expect(can(admin, { type }, finished)).toEqual({ allowed: true });
      }
      // Still refused: a new match (it has no result) and clearing one.
      expect(can(admin, { type: "add-match" }, finished)).toEqual({
        allowed: false,
        kind: "not-now",
        reason: forKind(PERMISSION_REASONS.finishedNoNewMatch, "evento"),
      });
      expect(can(admin, { type: "clear-result" }, finished)).toEqual({
        allowed: false,
        kind: "not-now",
        reason: forKind(PERMISSION_REASONS.finishedKeepsResult, "evento"),
      });
      // And the settings: its scoring and categories.
      for (const type of [
        "edit-tournament-scoring",
        "edit-evento-categories",
      ] as const) {
        expect(can(admin, { type }, finished)).toMatchObject({
          allowed: false,
          kind: "not-now",
        });
      }
    });
  });

  it.each([false, true])(
    "lets the admin change the scoring of a draft (results: %s; the page warns that they go)",
    hasResults => {
      expect(
        can(
          admin,
          { type: "edit-tournament-scoring" },
          facts("draft", hasResults)
        )
      ).toEqual({ allowed: true });
    }
  );

  it.each([
    ["in_progress", false, PERMISSION_REASONS.scoringNotDraft],
    ["in_progress", true, PERMISSION_REASONS.scoringNotDraft],
    ["finished", false, PERMISSION_REASONS.finishedSettings],
    ["finished", true, PERMISSION_REASONS.finishedSettings],
  ] as const)(
    "disables a scoring change in %s (results: %s), with the reason",
    (status, hasResults, reason) => {
      expect(
        can(
          admin,
          { type: "edit-tournament-scoring" },
          facts(status, hasResults)
        )
      ).toEqual({ allowed: false, kind: "not-now", reason });
    }
  );

  it("disables editing a finished tournament's name and club, with the reason", () => {
    expect(
      can(admin, { type: "edit-tournament-details" }, facts("finished"))
    ).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.finishedSettings,
    });
  });

  it.each([
    "edit-tournament-details",
    "edit-tournament-scoring",
    "add-pair",
    "edit-pair",
    "add-match",
    "edit-match",
    "delete-match",
    "enter-result",
  ] as const)(
    "refuses %s without the tournament's facts (fails closed)",
    type => {
      expect(can(admin, { type })).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.unknownTournament,
      });
    }
  );

  it.each(actions)(
    "refuses %s to an admin whose user id is missing or empty",
    type => {
      const refused = {
        allowed: false,
        kind: "never",
        reason: PERMISSION_REASONS.unknownUser,
      };
      // Only a cast can drop the id: the types require it.
      const noId = { role: "admin" } as unknown as ActingUser;

      expect(can(noId, { type }, facts("draft"))).toEqual(refused);
      expect(can({ id: "", role: "admin" }, { type }, facts("draft"))).toEqual(
        refused
      );
    }
  );

  it("still opens a section from the role alone (the login landing check)", () => {
    expect(can({ role: "admin" }, open("tournaments"))).toEqual({
      allowed: true,
    });
  });

  it.each(actions)("never lets a user with an unknown role %s", type => {
    expect(
      can({ id: "u3", role: "superadmin" }, { type }, facts("draft"))
    ).toEqual({
      allowed: false,
      kind: "never",
      reason: PERMISSION_REASONS.noPanel,
    });
  });
});

describe("an operator's tournament actions, by status and assignment (issue 26)", () => {
  type Status = TournamentFacts["status"];
  const context = (
    status: Status,
    operatorIds: readonly string[]
  ): PermissionContext => ({
    tournament: { status, hasResults: true, operatorIds },
    match: { hasResult: false },
  });
  const assigned = (status: Status) => context(status, ["u9", operator.id]);
  const unassigned = (status: Status) => context(status, ["u9"]);

  const ALLOWED = { allowed: true };
  const never = (reason: string) => ({ allowed: false, kind: "never", reason });
  const notNow = (reason: string) => ({
    allowed: false,
    kind: "not-now",
    reason,
  });
  const ADMIN_ONLY = never(PERMISSION_REASONS.tournamentAdminOnly);
  const FINISHED = never(PERMISSION_REASONS.finished);

  // What an assigned operator may do, per action and status: the spec's
  // "Operator scope by status".
  const MATRIX: [
    PanelAction["type"],
    Record<Status, ReturnType<typeof never> | typeof ALLOWED>,
  ][] = [
    [
      "view-tournament-list",
      { draft: ALLOWED, in_progress: ALLOWED, finished: ALLOWED },
    ],
    [
      "view-tournament",
      { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED },
    ],
    [
      "create-tournament",
      { draft: ADMIN_ONLY, in_progress: ADMIN_ONLY, finished: ADMIN_ONLY },
    ],
    [
      "edit-tournament-details",
      { draft: ADMIN_ONLY, in_progress: ADMIN_ONLY, finished: ADMIN_ONLY },
    ],
    [
      "edit-tournament-scoring",
      { draft: ADMIN_ONLY, in_progress: ADMIN_ONLY, finished: ADMIN_ONLY },
    ],
    [
      "assign-operators",
      { draft: ADMIN_ONLY, in_progress: ADMIN_ONLY, finished: ADMIN_ONLY },
    ],
    [
      "add-pair",
      {
        draft: ALLOWED,
        in_progress: notNow(PERMISSION_REASONS.pairsInProgress),
        finished: FINISHED,
      },
    ],
    [
      "edit-pair",
      {
        draft: ALLOWED,
        in_progress: notNow(PERMISSION_REASONS.pairsInProgress),
        finished: FINISHED,
      },
    ],
    ["add-match", { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED }],
    [
      "edit-match",
      { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED },
    ],
    [
      "delete-match",
      { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED },
    ],
    [
      "enter-result",
      { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED },
    ],
    [
      "clear-result",
      { draft: ALLOWED, in_progress: ALLOWED, finished: FINISHED },
    ],
    [
      "edit-delay-and-notice",
      {
        draft: notNow(PERMISSION_REASONS.notInProgress),
        in_progress: ALLOWED,
        finished: FINISHED,
      },
    ],
    [
      "start-tournament",
      {
        draft: never(PERMISSION_REASONS.lifecycleAdminOnly),
        in_progress: never(PERMISSION_REASONS.lifecycleAdminOnly),
        finished: never(PERMISSION_REASONS.lifecycleAdminOnly),
      },
    ],
    [
      "finish-tournament",
      {
        draft: never(PERMISSION_REASONS.lifecycleAdminOnly),
        in_progress: never(PERMISSION_REASONS.lifecycleAdminOnly),
        finished: never(PERMISSION_REASONS.lifecycleAdminOnly),
      },
    ],
    [
      "return-tournament-to-draft",
      {
        draft: never(PERMISSION_REASONS.lifecycleAdminOnly),
        in_progress: never(PERMISSION_REASONS.lifecycleAdminOnly),
        finished: never(PERMISSION_REASONS.lifecycleAdminOnly),
      },
    ],
  ];

  describe.each(MATRIX)("%s", (type, byStatus) => {
    it.each(["draft", "in_progress", "finished"] as const)(
      "for an assigned operator in %s",
      status => {
        expect(
          can(operator, { type } as PanelAction, {
            ...assigned(status),
            fixture: { pairs: 2, matches: 1 },
          })
        ).toEqual(byStatus[status]);
      }
    );
  });

  // The actions on one tournament that an assigned operator may do in
  // some status: an operator who is not assigned can never do them.
  const SCOPED = [
    "view-tournament",
    "add-pair",
    "edit-pair",
    "add-match",
    "edit-match",
    "delete-match",
    "enter-result",
    "clear-result",
    "edit-delay-and-notice",
  ] as const satisfies readonly PanelAction["type"][];

  it.each(SCOPED)(
    "never lets an operator who is not assigned %s, in any status",
    type => {
      for (const status of ["draft", "in_progress", "finished"] as const) {
        expect(can(operator, { type }, unassigned(status))).toEqual(
          never(PERMISSION_REASONS.notAssigned)
        );
      }
    }
  );

  it.each(SCOPED)(
    "refuses %s to an operator without the tournament's facts with never (a 403, fails closed)",
    type => {
      expect(can(operator, { type })).toEqual({
        allowed: false,
        kind: "never",
        reason: PERMISSION_REASONS.unknownTournament,
      });
    }
  );

  it("compares the user's own id exactly: a similar id is not assigned", () => {
    for (const ids of [["U2"], [" u2"], ["u2 "], [""], []]) {
      expect(
        can(operator, { type: "view-tournament" }, context("draft", ids))
      ).toEqual(never(PERMISSION_REASONS.notAssigned));
    }
  });

  it.each(SCOPED)(
    "refuses %s to an assigned operator whose user id is missing",
    type => {
      // Only a cast can drop the id: the types require it.
      const noId = { role: "user" } as unknown as ActingUser;

      expect(can(noId, { type }, assigned("draft"))).toEqual(
        never(PERMISSION_REASONS.unknownUser)
      );
      // An empty id never matches an empty assignment either.
      expect(
        can({ id: "", role: "user" }, { type }, context("draft", [""]))
      ).toEqual(never(PERMISSION_REASONS.unknownUser));
    }
  );

  it("still never deletes a match with a result, for an assigned operator", () => {
    expect(
      can(
        operator,
        { type: "delete-match" },
        { ...assigned("draft"), match: { hasResult: true } }
      )
    ).toEqual(notNow(PERMISSION_REASONS.matchHasResult));
  });

  it("lets the admin still edit pairs in progress, as the exception", () => {
    for (const type of ["add-pair", "edit-pair"] as const) {
      expect(can(admin, { type }, unassigned("in_progress"))).toEqual(ALLOWED);
    }
  });

  it("asks a pair write by an operator to find the tournament still in draft, not the admin's", () => {
    expect(pairWritesNeedDraft("operator")).toBe(true);
    expect(pairWritesNeedDraft("admin")).toBe(false);
  });
});

describe("can move a tournament through its lifecycle (issue 25)", () => {
  const ready = { pairs: 4, matches: 6 };
  const context = (
    status: TournamentFacts["status"],
    fixture?: PermissionContext["fixture"]
  ): PermissionContext => ({
    tournament: { status, hasResults: false, operatorIds: [operator.id] },
    ...(fixture && { fixture }),
  });
  const lifecycle = [
    "start-tournament",
    "finish-tournament",
    "return-tournament-to-draft",
  ] as const satisfies readonly PanelAction["type"][];

  it.each([
    ["start-tournament", "draft"],
    ["finish-tournament", "in_progress"],
    ["return-tournament-to-draft", "in_progress"],
  ] as const)("lets the admin %s from %s", (type, status) => {
    expect(can(admin, { type }, context(status, ready))).toEqual({
      allowed: true,
    });
  });

  it.each([
    [{ pairs: 0, matches: 0 }, PERMISSION_REASONS.noPairs],
    [{ pairs: 0, matches: 3 }, PERMISSION_REASONS.noPairs],
    [{ pairs: 2, matches: 0 }, PERMISSION_REASONS.noMatches],
    [undefined, PERMISSION_REASONS.unknownFixture],
  ])(
    "disables starting a draft with %o, with the reason",
    (fixture, reason) => {
      expect(
        can(admin, { type: "start-tournament" }, context("draft", fixture))
      ).toEqual({ allowed: false, kind: "not-now", reason });
    }
  );

  it.each([
    ["start-tournament", "in_progress", PERMISSION_REASONS.startNotDraft],
    ["finish-tournament", "draft", PERMISSION_REASONS.notInProgress],
    ["return-tournament-to-draft", "draft", PERMISSION_REASONS.notInProgress],
  ] as const)(
    "disables %s from %s, with the reason",
    (type, status, reason) => {
      expect(can(admin, { type }, context(status, ready))).toEqual({
        allowed: false,
        kind: "not-now",
        reason,
      });
    }
  );

  it.each(lifecycle)(
    "never moves a finished tournament: %s is refused with the finished lock",
    type => {
      expect(can(admin, { type }, context("finished", ready))).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finished,
      });
    }
  );

  it.each(lifecycle)("refuses %s without the tournament's facts", type => {
    expect(can(admin, { type }, { fixture: ready })).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.unknownTournament,
    });
  });

  it.each(lifecycle)(
    "never lets an operator %s, in any status (admin only, also after issue 26)",
    type => {
      for (const status of ["draft", "in_progress", "finished"] as const) {
        expect(can(operator, { type }, context(status, ready))).toEqual({
          allowed: false,
          kind: "never",
          reason: PERMISSION_REASONS.lifecycleAdminOnly,
        });
      }
    }
  );
});

describe("buttonState (the button rule)", () => {
  it("renders an allowed action enabled", () => {
    expect(buttonState({ allowed: true })).toEqual({ state: "enabled" });
  });

  it("hides an action the role can never do", () => {
    expect(
      buttonState({ allowed: false, kind: "never", reason: "Nunca" })
    ).toEqual({ state: "hidden" });
  });

  it("renders an action that does not apply now disabled, with its reason", () => {
    expect(
      buttonState({
        allowed: false,
        kind: "not-now",
        reason: "Ya tiene resultado",
      })
    ).toEqual({ state: "disabled", reason: "Ya tiene resultado" });
  });
});

describe("an evento's listing (issue 44)", () => {
  const evento = (status: TournamentStatus) => ({
    kind: "evento" as const,
    tournament: { status, hasResults: true, operatorIds: ["u2"] },
  });

  it.each(["draft", "in_progress", "finished"] as const)(
    "lets the admin change whether a %s evento is listed",
    status => {
      expect(
        can(admin, { type: "edit-evento-listing" }, evento(status))
      ).toEqual({ allowed: true });
    }
  );

  it("never lets an operator change it, even on an evento assigned to them", () => {
    for (const status of ["draft", "in_progress", "finished"] as const) {
      expect(
        can(operator, { type: "edit-evento-listing" }, evento(status))
      ).toMatchObject({ allowed: false, kind: "never" });
    }
  });

  it("keeps the name and club locked on a finished evento", () => {
    expect(
      can(admin, { type: "edit-tournament-details" }, evento("finished"))
    ).toMatchObject({ allowed: false, kind: "not-now" });
  });

  it("refuses without the evento's facts (fails closed)", () => {
    expect(
      can(admin, { type: "edit-evento-listing" }, { kind: "evento" })
    ).toMatchObject({ allowed: false, kind: "not-now" });
  });
});

describe("an evento's categories and scoring (issue 36)", () => {
  const evento = (status: TournamentStatus) => ({
    kind: "evento" as const,
    tournament: { status, hasResults: false, operatorIds: [] },
  });

  it("lets the admin change the categories and their scoring only in a draft, in the evento's words", () => {
    for (const type of [
      "edit-evento-categories",
      "edit-tournament-scoring",
    ] as const) {
      expect(can(admin, { type }, evento("draft"))).toEqual({ allowed: true });
      const started = can(admin, { type }, evento("in_progress"));
      expect(started).toMatchObject({ allowed: false, kind: "not-now" });
      expect(started.allowed || started.reason).toMatch(/evento/);
      expect(started.allowed || started.reason).not.toMatch(/torneo/);
      const finished = can(admin, { type }, evento("finished"));
      expect(finished).toMatchObject({ allowed: false, kind: "not-now" });
      expect(finished.allowed || finished.reason).not.toMatch(/torneo/);
    }
  });

  it("never lets an operator change them", () => {
    expect(
      can(operator, { type: "edit-evento-categories" }, evento("draft"))
    ).toMatchObject({ allowed: false, kind: "never" });
  });

  it("keeps the federation's words without a kind", () => {
    expect(
      can(
        admin,
        { type: "edit-tournament-scoring" },
        {
          tournament: {
            status: "in_progress",
            hasResults: false,
            operatorIds: [],
          },
        }
      )
    ).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.scoringNotDraft,
    });
  });
});
