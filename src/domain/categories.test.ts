import { describe, expect, it } from "vitest";

import {
  byCategoryOrder,
  categoryChange,
  categorySlug,
  isLowerCategory,
} from "./categories.js";

const categories = [
  { name: "Primera", sortOrder: 10 },
  { name: "Segunda", sortOrder: 20 },
  { name: "Tercera", sortOrder: 30 },
  { name: "Cuarta", sortOrder: 40 },
];

describe("categorySlug", () => {
  it("turns a category into its URL segment", () => {
    expect(categorySlug("Primera")).toBe("primera");
    expect(categorySlug("Séptima")).toBe("septima");
  });
});

describe("byCategoryOrder", () => {
  it("orders categories by sort order, highest first", () => {
    expect(
      ["Cuarta", "Primera", "Tercera", "Segunda"].sort(
        byCategoryOrder(categories)
      )
    ).toEqual(["Primera", "Segunda", "Tercera", "Cuarta"]);
  });

  it("follows the list's sort order, not a fixed one", () => {
    const withElite = [...categories, { name: "Elite", sortOrder: 0 }];

    expect(
      ["Primera", "Elite", "Segunda"].sort(byCategoryOrder(withElite))
    ).toEqual(["Elite", "Primera", "Segunda"]);
  });

  it("puts unknown categories last, alphabetically", () => {
    expect(
      ["Mujeres", "Cuarta", "Goma", "Primera"].sort(byCategoryOrder(categories))
    ).toEqual(["Primera", "Cuarta", "Goma", "Mujeres"]);
  });
});

describe("isLowerCategory", () => {
  it("is true only when the first category is lower than the second", () => {
    expect(isLowerCategory("Tercera", "Segunda", categories)).toBe(true);
    expect(isLowerCategory("Segunda", "Tercera", categories)).toBe(false);
    expect(isLowerCategory("Segunda", "Segunda", categories)).toBe(false);
  });

  it("is false when either category is unknown", () => {
    expect(isLowerCategory("Quinta", "Primera", categories)).toBe(false);
    expect(isLowerCategory("Cuarta", "Quinta", categories)).toBe(false);
  });
});

describe("categoryChange", () => {
  it("is no change for the first entry of the history", () => {
    expect(categoryChange(undefined, "Tercera", categories)).toBe("none");
  });

  it("is an ascenso when the category is higher than the previous one", () => {
    expect(categoryChange("Tercera", "Segunda", categories)).toBe("ascenso");
  });

  it("is a descenso when the category is lower than the previous one", () => {
    expect(categoryChange("Segunda", "Tercera", categories)).toBe("descenso");
  });

  it("compares by sort order when the categories are two apart", () => {
    expect(categoryChange("Cuarta", "Segunda", categories)).toBe("ascenso");
    expect(categoryChange("Primera", "Tercera", categories)).toBe("descenso");
  });

  it("is no change when either category is unknown", () => {
    expect(categoryChange("Quinta", "Cuarta", categories)).toBe("none");
    expect(categoryChange("Cuarta", "Quinta", categories)).toBe("none");
  });

  it("is no change when the category repeats", () => {
    expect(categoryChange("Tercera", "Tercera", categories)).toBe("none");
  });
});
