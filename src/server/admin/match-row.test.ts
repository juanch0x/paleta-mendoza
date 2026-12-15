import { describe, expect, it } from "vitest";

import { readFile } from "node:fs/promises";
import { escapeHTML, spreadAttributes } from "astro/runtime/server/index.js";

import { mendozaNow, mendozaToday } from "../../domain/match-schedule";
import { storedMatch } from "../../tests/fake-matches";
import type { RowEdit } from "./editable-row";
import { cardAttributes, matchRow } from "./match-row";

const GROUP = { id: "grupo", name: "Fase de grupos" };
const SEMI = { id: "semifinal", name: "Semifinal" };
const LINK: RowEdit = { kind: "link", href: "/admin/torneos/t/partidos/1" };
const LUCAS_TOMAS = { pairId: 10, name: "Lucas Ferreyra / Tomás Aguirre" };
const MARTIN_PABLO = { pairId: 11, name: "Martín Videla / Pablo Ortiz" };
/** Saturday 13 February 2027, 15:00 in Mendoza. */
const NOW = "2027-02-13T15:00";

const rowOf = (
  overrides: Parameters<typeof storedMatch>[1] = {},
  context: Partial<Parameters<typeof matchRow>[1]> = {}
) =>
  matchRow(storedMatch(1, { scheduledAt: "2027-02-13T09:00", ...overrides }), {
    categoryName: "Cuarta",
    stage: GROUP,
    edit: LINK,
    now: NOW,
    ...context,
  });

describe("matchRow", () => {
  it("badges a grupo match with its zone", () => {
    const row = rowOf({ zone: "A" });

    expect(row).toMatchObject({
      time: "09:00",
      category: "Cuarta",
      stage: "Zona A",
    });
  });

  it("badges a knockout match with its stage", () => {
    const row = rowOf({ stageId: "semifinal", zone: null }, { stage: SEMI });

    expect(row.stage).toBe("Semifinal");
  });

  it("names an empty side A definir", () => {
    const row = rowOf({ sideA: LUCAS_TOMAS, sideB: null });

    expect(row.sides).toEqual([
      { name: "Lucas Ferreyra / Tomás Aguirre", undecided: false, sets: [] },
      { name: "A definir", undecided: true, sets: [] },
    ]);
  });

  it("lines up each set's games, marking the set winners and the match winner", () => {
    const row = rowOf({
      sideA: LUCAS_TOMAS,
      sideB: MARTIN_PABLO,
      sets: [
        [12, 8],
        [9, 12],
        [7, 5],
      ],
    });

    expect(row.sides).toEqual([
      {
        name: "Lucas Ferreyra / Tomás Aguirre",
        undecided: false,
        outcome: "won",
        sets: [
          { games: 12, wonSet: true },
          { games: 9, wonSet: false },
          { games: 7, wonSet: true },
        ],
      },
      {
        name: "Martín Videla / Pablo Ortiz",
        undecided: false,
        outcome: "lost",
        sets: [
          { games: 8, wonSet: false },
          { games: 12, wonSet: true },
          { games: 5, wonSet: false },
        ],
      },
    ]);
    expect(row.result).toBe("12-8, 9-12, 7-5");
    expect(row.missingResult).toBe(false);
  });

  it("marks side B as the winner when it won more sets", () => {
    const row = rowOf({
      sets: [
        [10, 12],
        [8, 12],
      ],
    });

    expect(row.sides.map(side => side.outcome)).toEqual(["lost", "won"]);
  });

  describe("Falta resultado", () => {
    it("shows for a past match without a result", () => {
      expect(rowOf({ scheduledAt: "2027-02-13T09:00" }).missingResult).toBe(
        true
      );
      expect(rowOf({ scheduledAt: "2027-02-12T21:00" }).missingResult).toBe(
        true
      );
    });

    it("does not show for a future match: no red border, no circle, nothing in the name", () => {
      const future = rowOf({ scheduledAt: "2027-02-13T15:30" });
      expect(future.missingResult).toBe(false);
      expect(future.label).not.toContain("Falta");
      expect(rowOf({ scheduledAt: "2027-02-14T09:00" }).missingResult).toBe(
        false
      );
    });

    it("never shows for a match with no time", () => {
      const row = rowOf({ scheduledAt: null });

      expect(row.missingResult).toBe(false);
      expect(row.time).toBe("Sin hora");
    });

    it("does not show for a past match with a result", () => {
      const row = rowOf({ sets: [[12, 3]] });

      expect(row.missingResult).toBe(false);
    });

    it("compares against Mendoza's time, not UTC", () => {
      // 23:30 UTC is 20:30 in Mendoza: a 21:00 match has not started yet.
      const now = mendozaNow(new Date("2027-02-13T23:30:00Z"));

      expect(now).toBe("2027-02-13T20:30");
      expect(
        rowOf({ scheduledAt: "2027-02-13T21:00" }, { now }).missingResult
      ).toBe(false);
      expect(
        rowOf({ scheduledAt: "2027-02-13T20:00" }, { now }).missingResult
      ).toBe(true);
    });
  });

  it("names the card link by its time, badges, pairs, state and note", () => {
    expect(
      rowOf({ zone: "A", sideA: LUCAS_TOMAS, sideB: MARTIN_PABLO }).label
    ).toBe(
      "Cargar resultado del partido de las 09:00, Cuarta, Zona A: Lucas Ferreyra / Tomás Aguirre contra Martín Videla / Pablo Ortiz. Falta cargar el resultado."
    );
    expect(
      rowOf({ scheduledAt: null, zone: "A", sets: [[12, 3]], note: "W.O." })
        .label
    ).toBe(
      "Corregir resultado del partido sin hora, Cuarta, Zona A: A definir contra A definir. Resultado: 12-3. Nota: W.O."
    );
  });

  it("gives a finished tournament's match no link and no chevron", () => {
    const row = rowOf({}, { edit: { kind: "none" } });

    expect(row.edit).toEqual({ kind: "none" });
    expect(cardAttributes(row)).toEqual({});
  });

  it("makes the card a link named by the label", () => {
    const row = rowOf();

    expect(cardAttributes(row)).toEqual({
      href: "/admin/torneos/t/partidos/1",
      "aria-label": row.label,
    });
  });

  it("ties a disabled card to its reason", () => {
    const row = rowOf({}, { edit: { kind: "disabled", reason: "No." } });

    expect(cardAttributes(row)).toEqual({
      role: "group",
      "aria-label": row.label,
      "aria-describedby": "row-reason-partido-1",
    });
  });

  it("does not crown a winner on a tied set, nor bold its games", () => {
    const row = rowOf({ sets: [[12, 12]] });

    expect(row.sides.map(side => side.outcome)).toEqual([undefined, undefined]);
    expect(row.sides.map(side => side.sets[0].wonSet)).toEqual([false, false]);
  });

  it("gives a level match (one set each) no winner", () => {
    const row = rowOf({
      sets: [
        [12, 8],
        [8, 12],
      ],
    });

    expect(row.sides.map(side => side.outcome)).toEqual([undefined, undefined]);
    expect(row.sides[0].sets.map(set => set.wonSet)).toEqual([true, false]);
  });

  it("shows a W.O. note on a match without sets", () => {
    const row = rowOf({ scheduledAt: "2027-02-14T09:00", note: "W.O." });

    expect(row).toMatchObject({ note: "W.O.", missingResult: false });
    expect(row.result).toBeUndefined();
    expect(row.sides.map(side => side.sets)).toEqual([[], []]);
  });

  describe("escaping", () => {
    // Vitest 3 runs on Vite 6 and cannot load Astro 7's Vite 8 config, so
    // MatchRow cannot be rendered with the Container API here. The card puts
    // every value through Astro's own escaping instead: `cardAttributes` is
    // spread (`spreadAttributes`), names and the note are `{expressions}`
    // (`escapeHTML`), and nothing uses `set:html`.
    const nasty = 'Ana "La <Zurda>" & Beto';
    const row = rowOf({
      sideA: { pairId: 10, name: nasty },
      note: 'Cambio: "Ceci" <por> Ana & Beto',
    });

    it("escapes quotes and ampersands in the aria-label", () => {
      const html = String(spreadAttributes(cardAttributes(row)));

      expect(html).toContain(
        'aria-label="Abrir partido de las 09:00, Cuarta, Zona A: Ana &quot;La <Zurda>&quot; &amp; Beto contra A definir. Falta cargar el resultado. Nota: Cambio: &quot;Ceci&quot; <por> Ana &amp; Beto"'
      );
      expect(html).not.toContain('"La');
    });

    it("escapes the pair name and the note as text", () => {
      expect(String(escapeHTML(row.sides[0].name))).toBe(
        "Ana &quot;La &lt;Zurda&gt;&quot; &amp; Beto"
      );
      expect(String(escapeHTML(row.note ?? ""))).toBe(
        "Cambio: &quot;Ceci&quot; &lt;por&gt; Ana &amp; Beto"
      );
    });

    it("renders the card's values only through Astro's escaping", async () => {
      const source = await readFile(
        new URL(
          "../../components/admin/tournaments/MatchRow.astro",
          import.meta.url
        ),
        "utf8"
      );

      expect(source).not.toContain("set:html");
      expect(source).toContain("{...cardAttributes(row)}");
      expect(source).toContain("{side.name}");
      expect(source).toContain("Nota: {row.note}");
    });
  });
});

describe("the missing result marker in MatchRow", () => {
  // Source checks (see "escaping" above for why it is not rendered here).
  const card = () =>
    readFile(
      new URL(
        "../../components/admin/tournaments/MatchRow.astro",
        import.meta.url
      ),
      "utf8"
    );

  it("turns the border red only for a missing result, with a danger token", async () => {
    const source = await card();

    expect(source).toContain(
      'row.missingResult ? "border-danger-border" : "border-border"'
    );
    expect(source).not.toContain("Falta resultado");
  });

  it("draws the red ! only for a missing result, hidden and not focusable", async () => {
    const source = await card();
    const circle = source.match(
      /row\.missingResult && \(\s*(<span[^>]*>)\s*!\s*<\/span>/
    );

    expect(circle).not.toBeNull();
    const tag = circle![1];
    expect(tag).toContain('aria-hidden="true"');
    expect(tag).toContain("bg-danger");
    expect(tag).not.toMatch(/tabindex|role=|onclick|href/i);
    expect(source.match(/data-missing-result/g)).toHaveLength(1);
  });

  it("keeps the time and badges on the left, the ! and the chevron on the right", async () => {
    const source = await card();
    const right = source.indexOf('<div class="flex h-7 shrink-0 items-center');

    expect(right).toBeGreaterThan(source.indexOf("{row.stage}"));
    expect(source.indexOf("data-missing-result")).toBeGreaterThan(right);
    expect(source.indexOf("data-chevron")).toBeGreaterThan(
      source.indexOf("data-missing-result")
    );
    expect(source).toMatch(
      /isLink && \(\s*<svg\s+aria-hidden="true"\s+data-chevron/
    );
    expect(source).not.toContain("PencilIcon");
  });
});

describe("Falta resultado at the start minute", () => {
  it("is not flagged at exactly now, and is one minute after", () => {
    expect(rowOf({ scheduledAt: NOW }).missingResult).toBe(false);
    expect(rowOf({ scheduledAt: "2027-02-13T14:59" }).missingResult).toBe(true);
  });

  it("counts an empty result (sets: []) as none", () => {
    const row = rowOf({ sets: [] });

    expect(row.missingResult).toBe(true);
    expect(row.result).toBeUndefined();
    expect(row.label).toContain("Falta cargar el resultado.");
  });
});

describe("mendozaNow", () => {
  it("is still the previous Mendoza day at 02:30 UTC", () => {
    const now = mendozaNow(new Date("2027-02-14T02:30:00Z"));

    expect(now).toBe("2027-02-13T23:30");
    expect(mendozaToday(new Date("2027-02-14T02:30:00Z"))).toBe("2027-02-13");
    expect(
      rowOf({ scheduledAt: "2027-02-13T23:45" }, { now }).missingResult
    ).toBe(false);
    expect(
      rowOf({ scheduledAt: "2027-02-13T23:15" }, { now }).missingResult
    ).toBe(true);
  });

  it("is 23:59 of the previous day at 02:59 UTC", () => {
    expect(mendozaNow(new Date("2027-02-14T02:59:00Z"))).toBe(
      "2027-02-13T23:59"
    );
    expect(mendozaToday(new Date("2027-02-14T02:59:00Z"))).toBe("2027-02-13");
  });

  it("turns to the next day at 03:00 UTC", () => {
    expect(mendozaNow(new Date("2027-02-14T03:00:00Z"))).toBe(
      "2027-02-14T00:00"
    );
    expect(mendozaToday(new Date("2027-02-14T03:00:00Z"))).toBe("2027-02-14");
  });
});
