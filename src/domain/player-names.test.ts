import { describe, expect, it } from "vitest";
import { normalizePlayerName } from "./player-names.js";

describe("normalizePlayerName", () => {
  it("ignores accents, case and repeated spaces", () => {
    expect(normalizePlayerName("  José   PRUEBA ")).toBe("jose prueba");
  });
});
