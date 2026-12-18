import { describe, expect, it } from "vitest";

import type { TournamentFacts } from "../access/permissions";
import { settingsRows, type SettingsRowSpec } from "./settings-rows";
import type { Panel } from "./tournaments";

// The settings rows shared by the tournament, evento and evento category
// screens: one function, the kind only changing the reasons' wording.

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Admin", email: "admin@example.com", role: "admin" },
};

const facts = (status: TournamentFacts["status"]): TournamentFacts => ({
  status,
  hasResults: false,
  operatorIds: [],
});

const SPECS: SettingsRowSpec[] = [
  {
    label: "Puntuación",
    value: "Al mejor de 1",
    editName: "puntuación",
    edit: { action: { type: "edit-tournament-scoring" }, href: "/puntuacion" },
  },
  { label: "Dirección", value: "/x/", editName: "dirección" },
];

describe("settingsRows", () => {
  it("links a row's Editar while the action is allowed, and leaves a row without one read only", () => {
    expect(
      settingsRows("federation", admin, facts("draft"), SPECS).map(r => r.edit)
    ).toEqual([{ kind: "link", href: "/puntuacion" }, { kind: "none" }]);
  });

  it.each([
    ["federation", "torneo"],
    ["evento", "evento"],
  ] as const)(
    "disables a row limited now with the reason in the %s's words",
    (kind, noun) => {
      const [scoring] = settingsRows(kind, admin, facts("in_progress"), SPECS);
      expect(scoring?.edit).toEqual({
        kind: "disabled",
        reason: expect.stringContaining(noun),
      });
    }
  );

  it("shows a finished record's lock once (no Editar), or on each row when asked", () => {
    const finished = facts("finished");
    expect(
      settingsRows("evento", admin, finished, SPECS).map(r => r.edit.kind)
    ).toEqual(["none", "none"]);
    expect(
      settingsRows("evento", admin, finished, SPECS, "row")[0]?.edit
    ).toMatchObject({
      kind: "disabled",
      reason: expect.stringContaining("evento"),
    });
  });

  it("shows no Editar to no one", () => {
    expect(
      settingsRows("evento", undefined, facts("draft"), SPECS).map(r => r.edit)
    ).toEqual([{ kind: "none" }, { kind: "none" }]);
  });
});
