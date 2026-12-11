import { describe, expect, it } from "vitest";

import {
  buttonState,
  can,
  panelRole,
  PERMISSION_REASONS,
  type PanelSection,
} from "./permissions";

const admin = { role: "admin" };
const operator = { role: "user" };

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
      expect(can({ role: "superadmin" }, open(section))).toEqual({
        allowed: false,
        kind: "never",
        reason: PERMISSION_REASONS.noPanel,
      });
      expect(can({ role: null }, open(section)).allowed).toBe(false);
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
