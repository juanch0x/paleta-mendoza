import { describe, expect, it } from "vitest";

import { rowEdit } from "./editable-row";

describe("rowEdit (the refined button rule)", () => {
  it("links to the form when the action is enabled", () => {
    expect(rowEdit({ state: "enabled" }, "/admin/x/editar", false)).toEqual({
      kind: "link",
      href: "/admin/x/editar",
    });
  });

  it("disables the row's Editar with its reason when only that row is limited", () => {
    expect(
      rowEdit({ state: "disabled", reason: "En curso" }, "/admin/x", false)
    ).toEqual({ kind: "disabled", reason: "En curso" });
  });

  it.each([
    { state: "enabled" } as const,
    { state: "disabled", reason: "Terminó" } as const,
  ])("shows no Editar at all when the whole record is locked (%o)", state => {
    expect(rowEdit(state, "/admin/x", true)).toEqual({ kind: "none" });
  });

  it("shows no Editar for an action the role can never do", () => {
    expect(rowEdit({ state: "hidden" }, "/admin/x", false)).toEqual({
      kind: "none",
    });
  });
});
