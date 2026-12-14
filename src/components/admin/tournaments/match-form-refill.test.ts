import { describe, expect, it } from "vitest";

import {
  formSteps,
  matchCatalog,
} from "../../../server/admin/tournament-matches";
import { FAKE_MATCH_PAIRS } from "../../../tests/fake-matches";
import { FAKE_CATEGORIES } from "../../../tests/fake-pairs";
import { refillPlan } from "./match-form-refill";

const catalog = matchCatalog("t", FAKE_CATEGORIES, FAKE_MATCH_PAIRS);
const choice = (overrides: Partial<Parameters<typeof refillPlan>[1]> = {}) => ({
  categoryId: "tercera",
  stageId: "grupo",
  zone: "A",
  sideA: "10",
  sideB: "11",
  ...overrides,
});
const NEW = { mode: "new" } as const;
const values = (options: { value: string }[]) => options.map(o => o.value);

describe("refillPlan (the match form's inline script)", () => {
  it("shows the zone for a group match of a category with zones, offering only that zone's pairs", () => {
    const plan = refillPlan(catalog, choice(), NEW);
    expect(plan).toMatchObject({
      showZone: true,
      zone: "A",
      sideA: "10",
      sideB: "11",
    });
    expect(values(plan.zones)).toEqual(["A", "B"]);
    expect(values(plan.sides)).toEqual(["10", "11"]);
  });

  it("drops a side that does not fit the zone", () => {
    const plan = refillPlan(catalog, choice({ zone: "B", sideA: "12" }), NEW);
    expect(values(plan.sides)).toEqual(["12"]);
    expect(plan).toMatchObject({ sideA: "12", sideB: "" });
  });

  it("hides the zone for another stage and offers every pair of the category", () => {
    const plan = refillPlan(catalog, choice({ stageId: "final" }), NEW);
    expect(plan).toMatchObject({ showZone: false, zone: "" });
    expect(values(plan.sides)).toEqual(["10", "11", "12"]);
  });

  it("hides the zone of a category without zones and keeps no side of the old category", () => {
    const plan = refillPlan(catalog, choice({ categoryId: "cuarta" }), NEW);
    expect(plan).toMatchObject({ showZone: false, sideA: "", sideB: "" });
    expect(values(plan.sides)).toEqual(["20"]);
  });

  it("offers nothing but «A definir» before a category is chosen", () => {
    expect(refillPlan(catalog, choice({ categoryId: "" }), NEW).sides).toEqual(
      []
    );
  });

  describe("the fields step by step", () => {
    const none = { sideA: "", sideB: "" };

    it("shows no zone and no pairs before a category is chosen", () => {
      expect(
        refillPlan(catalog, choice({ categoryId: "", zone: "", ...none }), NEW)
      ).toMatchObject({ showZone: false, showSides: false });
    });

    it("shows the pairs as soon as a category of another stage is chosen", () => {
      expect(
        refillPlan(catalog, choice({ stageId: "final" }), {
          mode: "new",
          changed: "categoryId",
        })
      ).toMatchObject({ showZone: false, showSides: true });
    });

    it("shows the zone first for a group match, and the pairs once a zone is chosen", () => {
      expect(
        refillPlan(catalog, choice({ zone: "", ...none }), NEW)
      ).toMatchObject({ showZone: true, showSides: false });
      expect(
        refillPlan(catalog, choice(), { mode: "new", changed: "zone" })
      ).toMatchObject({ showZone: true, showSides: true });
    });

    it("clears both pairs when the category or the zone changes", () => {
      for (const changed of ["categoryId", "zone"] as const)
        expect(
          refillPlan(catalog, choice({ stageId: "final" }), {
            mode: "new",
            changed,
          })
        ).toMatchObject({ sideA: "", sideB: "" });
    });

    it("keeps the pairs that still fit, and shows them, when only the stage changes", () => {
      expect(
        refillPlan(catalog, choice({ stageId: "final" }), {
          mode: "new",
          changed: "stageId",
        })
      ).toMatchObject({ sideA: "10", sideB: "11", showSides: true });
      // To Grupo with no zone yet: the chosen pairs stay in sight.
      expect(
        refillPlan(catalog, choice({ zone: "" }), {
          mode: "new",
          changed: "stageId",
        })
      ).toMatchObject({ sideA: "10", sideB: "11", showSides: true });
    });

    it("always shows the pairs on an edit, even a group match with no zone yet", () => {
      expect(
        refillPlan(catalog, choice({ zone: "", ...none }), {
          mode: "edit",
          changed: "stageId",
        })
      ).toMatchObject({ showZone: true, showSides: true });
    });

    it("explains zone A for a group match of a category without zones, showing no pairs", () => {
      const plan = refillPlan(
        catalog,
        choice({ categoryId: "cuarta", zone: "" }),
        { mode: "new", changed: "categoryId" }
      );
      expect(plan).toMatchObject({
        showZone: false,
        showSides: false,
        noZones: { categoryName: "Cuarta", href: "/admin/torneos/t/cuarta" },
      });
      expect(
        refillPlan(catalog, choice({ stageId: "final" }), NEW).noZones
      ).toBeUndefined();
    });
  });
});

describe("the server and the script show the same steps", () => {
  // [mode, category, stage, zone, side A, side B]
  const CASES = [
    ["new", "", "", "", "", ""],
    ["new", "tercera", "", "", "", ""],
    ["new", "tercera", "semifinal", "", "", ""],
    ["new", "tercera", "grupo", "", "", ""],
    ["new", "tercera", "grupo", "A", "", ""],
    ["new", "tercera", "grupo", "", "10", ""],
    ["new", "tercera", "grupo", "B", "", "12"],
    ["new", "cuarta", "grupo", "", "", ""],
    ["new", "cuarta", "final", "", "20", ""],
    ["new", "", "grupo", "", "", ""],
    ["edit", "tercera", "grupo", "", "", ""],
    ["edit", "tercera", "grupo", "A", "10", "11"],
    ["edit", "cuarta", "grupo", "", "", ""],
    ["edit", "cuarta", "semifinal", "", "20", ""],
  ] as const;

  it.each(CASES)(
    "%s match, category «%s», stage «%s», zone «%s», sides «%s» «%s»",
    (mode, categoryId, stageId, zone, sideA, sideB) => {
      const server = formSteps(
        { categoryId, stageId, zone, scheduledAt: "", sideA, sideB, note: "" },
        FAKE_CATEGORIES,
        FAKE_MATCH_PAIRS,
        mode
      );
      const script = refillPlan(
        catalog,
        { categoryId, stageId, zone, sideA, sideB },
        { mode }
      );
      expect({
        showZone: script.showZone,
        showSides: script.showSides,
      }).toEqual(server);
    }
  );
});
