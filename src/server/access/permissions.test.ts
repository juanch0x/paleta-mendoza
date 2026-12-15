import { describe, expect, it } from "vitest";

import {
  buttonState,
  can,
  panelRole,
  PERMISSION_REASONS,
  type ActingUser,
  type PanelAction,
  type PanelSection,
  type PermissionContext,
  type TournamentFacts,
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
  ];

  it.each(sections)("lets the admin open %s", section => {
    expect(can(admin, open(section))).toEqual({ allowed: true });
  });

  it.each(["home", "tournaments"] as const)(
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
  ): PermissionContext => ({ tournament: { status, hasResults } });

  const actions = [
    "view-tournaments",
    "create-tournament",
    "edit-tournament-details",
    "edit-tournament-scoring",
    "add-pair",
    "edit-pair",
    "add-match",
    "edit-match",
    "delete-match",
    "enter-result",
  ] as const satisfies readonly PanelAction["type"][];

  it.each(["view-tournaments", "create-tournament"] as const)(
    "lets the admin %s",
    type => {
      expect(can(admin, { type })).toEqual({ allowed: true });
    }
  );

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
    "disables %s in a finished tournament, with the reason",
    type => {
      expect(can(admin, { type }, facts("finished"))).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finished,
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

  it.each(["add-match", "edit-match", "delete-match", "enter-result"] as const)(
    "disables %s in a finished tournament, with the reason",
    type => {
      expect(
        can(
          admin,
          { type },
          { ...facts("finished"), match: { hasResult: false } }
        )
      ).toEqual({
        allowed: false,
        kind: "not-now",
        reason: PERMISSION_REASONS.finished,
      });
    }
  );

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
    ["finished", false, PERMISSION_REASONS.finished],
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

  it("disables editing a finished tournament, with the reason", () => {
    expect(
      can(admin, { type: "edit-tournament-details" }, facts("finished"))
    ).toEqual({
      allowed: false,
      kind: "not-now",
      reason: PERMISSION_REASONS.finished,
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

  it.each(actions)(
    "never lets an operator %s until issue 26, whatever the tournament",
    type => {
      for (const status of ["draft", "in_progress", "finished"] as const) {
        expect(can(operator, { type }, facts(status))).toEqual({
          allowed: false,
          kind: "never",
          reason: PERMISSION_REASONS.tournamentsAdminOnly,
        });
      }
    }
  );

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

describe("can move a tournament through its lifecycle (issue 25)", () => {
  const ready = { pairs: 4, matches: 6 };
  const context = (
    status: TournamentFacts["status"],
    fixture?: PermissionContext["fixture"]
  ): PermissionContext => ({
    tournament: { status, hasResults: false },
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
