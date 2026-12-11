import { describe, expect, it } from "vitest";

import { matchCatalog } from "../../../server/admin/tournament-matches";
import { FAKE_MATCH_PAIRS } from "../../../tests/fake-matches";
import { FAKE_CATEGORIES } from "../../../tests/fake-pairs";
import { refillPlan } from "./match-form-refill";

const catalog = matchCatalog(FAKE_CATEGORIES, FAKE_MATCH_PAIRS);
const choice = (overrides: Partial<Parameters<typeof refillPlan>[1]> = {}) => ({
  categoryId: "tercera",
  stageId: "grupo",
  zone: "A",
  sideA: "10",
  sideB: "11",
  ...overrides,
});
const values = (options: { value: string }[]) => options.map(o => o.value);

describe("refillPlan (the match form's inline script)", () => {
  it("shows the zone for a group match of a category with zones, offering only that zone's pairs", () => {
    const plan = refillPlan(catalog, choice());
    expect(plan).toMatchObject({
      showZone: true,
      zone: "A",
      sideA: "10",
      sideB: "11",
    });
    expect(values(plan.zones)).toEqual(["A", "B"]);
    expect(values(plan.sides)).toEqual(["10", "11"]);
  });

  it("drops the sides that no longer fit when the zone changes", () => {
    const plan = refillPlan(catalog, choice({ zone: "B", sideA: "12" }));
    expect(values(plan.sides)).toEqual(["12"]);
    expect(plan).toMatchObject({ sideA: "12", sideB: "" });
  });

  it("hides the zone for another stage and offers every pair of the category", () => {
    const plan = refillPlan(catalog, choice({ stageId: "final" }));
    expect(plan).toMatchObject({ showZone: false, zone: "" });
    expect(values(plan.sides)).toEqual(["10", "11", "12"]);
  });

  it("hides the zone of a category without zones and keeps no side of the old category", () => {
    const plan = refillPlan(catalog, choice({ categoryId: "cuarta" }));
    expect(plan).toMatchObject({ showZone: false, sideA: "", sideB: "" });
    expect(values(plan.sides)).toEqual(["20"]);
  });

  it("offers nothing but «A definir» before a category is chosen", () => {
    expect(refillPlan(catalog, choice({ categoryId: "" })).sides).toEqual([]);
  });
});
