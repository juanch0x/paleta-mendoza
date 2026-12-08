import { describe, expect, it } from "vitest";

import {
  CATEGORY_ENTRY_MESSAGES,
  POSITION_MESSAGES,
} from "../../domain/player-validation";
import type {
  Category,
  PlayerHistory,
  PlayerHistoryRepository,
} from "../../data/repositories/types";
import {
  categoryEntryPage,
  deleteCategoryPage,
  deleteCategoryPath,
  deletePositionPage,
  deletePositionPath,
  playerHistorySections,
  positionEntryPage,
} from "./player-history";

const ORIGIN = "https://paleta.example.com";
const SLUG = "agustin-flores";
const EDIT = "/admin/jugadores/agustin-flores/editar";
const CATEGORIES_URL = "/admin/jugadores/agustin-flores/categorias";
const POSITIONS_URL = "/admin/jugadores/agustin-flores/posiciones";
// Unordered on purpose: the page orders them by `sortOrder`.
const CATEGORIES: Category[] = [
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
];
const CATEGORY_OPTIONS = [
  { id: "primera", name: "Primera" },
  { id: "segunda", name: "Segunda" },
  { id: "tercera", name: "Tercera" },
  { id: "cuarta", name: "Cuarta" },
];
/** Cuarta, promoted to Tercera, demoted to Cuarta; two seasons. */
const FLORES: PlayerHistory = {
  categories: [
    { since: "2025-01-01", categoryId: "cuarta" },
    { since: "2026-01-01", categoryId: "tercera" },
    { since: "2026-08-28", categoryId: "cuarta" },
  ],
  positions: [
    { year: 2025, position: "zaguero" },
    { year: 2026, position: "delantero" },
  ],
};

/** In-memory history tables that record every write and can fail. */
function fakeDb() {
  const rows = new Map<string, PlayerHistory>([
    [
      SLUG,
      {
        categories: FLORES.categories.map(entry => ({ ...entry })),
        positions: FLORES.positions.map(entry => ({ ...entry })),
      },
    ],
  ]);
  const writes: string[] = [];
  const state = { fails: false, failsOnWrite: false, racing: false };
  const read = () => {
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const write = (what: string) => {
    writes.push(what);
    if (state.fails || state.failsOnWrite)
      throw new Error("D1_ERROR: network connection lost");
  };
  const history: PlayerHistoryRepository = {
    async get(slug) {
      read();
      const row = rows.get(slug);
      return (
        row && {
          categories: row.categories.map(entry => ({ ...entry })),
          positions: row.positions.map(entry => ({ ...entry })),
        }
      );
    },
    async addCategory(slug, entry) {
      write(`add category ${slug} ${entry.since}`);
      const row = rows.get(slug);
      if (!row) return "not-found";
      if (state.racing) return "duplicate";
      row.categories.push(entry);
      return "added";
    },
    async updateCategory(slug, currentSince, entry) {
      write(`update category ${slug} ${currentSince}`);
      const index = rows
        .get(slug)
        ?.categories.findIndex(item => item.since === currentSince);
      if (index === undefined || index < 0) return "not-found";
      if (state.racing) return "duplicate";
      rows.get(slug)!.categories[index] = entry;
      return "updated";
    },
    async deleteCategory(slug, since) {
      write(`delete category ${slug} ${since}`);
      const row = rows.get(slug);
      const before = row?.categories.length;
      if (row) row.categories = row.categories.filter(e => e.since !== since);
      return row && row.categories.length !== before ? "deleted" : "not-found";
    },
    async addPosition(slug, entry) {
      write(`add position ${slug} ${entry.year}`);
      const row = rows.get(slug);
      if (!row) return "not-found";
      if (state.racing) return "duplicate";
      row.positions.push(entry);
      return "added";
    },
    async updatePosition(slug, entry) {
      write(`update position ${slug} ${entry.year}`);
      const item = rows.get(slug)?.positions.find(e => e.year === entry.year);
      if (!item) return "not-found";
      item.position = entry.position;
      return "updated";
    },
    async deletePosition(slug, year) {
      write(`delete position ${slug} ${year}`);
      const row = rows.get(slug);
      const before = row?.positions.length;
      if (row) row.positions = row.positions.filter(e => e.year !== year);
      return row && row.positions.length !== before ? "deleted" : "not-found";
    },
  };
  const categories = {
    async list() {
      read();
      return CATEGORIES;
    },
  };
  const players = {
    async get(slug: string) {
      read();
      return slug === SLUG
        ? { slug, name: "Agustín Flores", clubId: null }
        : undefined;
    },
  };
  return { history, categories, players, rows, writes, state };
}

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);
const silent = { log: () => {} };

describe("playerHistorySections", () => {
  it("lists the history oldest first with the derived change, and positions newest first", async () => {
    const db = fakeDb();

    const result = await playerHistorySections({ ...db, slug: SLUG });

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: {
        slug: SLUG,
        categories: CATEGORY_OPTIONS,
        history: [
          {
            since: "2025-01-01",
            categoryId: "cuarta",
            categoryName: "Cuarta",
            change: "none",
          },
          {
            since: "2026-01-01",
            categoryId: "tercera",
            categoryName: "Tercera",
            change: "ascenso",
          },
          {
            since: "2026-08-28",
            categoryId: "cuarta",
            categoryName: "Cuarta",
            change: "descenso",
          },
        ],
        positions: [
          { year: 2026, position: "delantero" },
          { year: 2025, position: "zaguero" },
        ],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("shows a known saved notice and ignores an unknown one", async () => {
    const db = fakeDb();
    const notice = async (query: string) => {
      const result = await playerHistorySections({
        ...db,
        slug: SLUG,
        url: new URL(`${ORIGIN}${EDIT}${query}`),
      });
      return result.kind === "render" ? result.view.saved : "no render";
    };

    await expect(notice("?guardado=categoria-borrada")).resolves.toBe(
      "categoria-borrada"
    );
    await expect(notice("?guardado=toString")).resolves.toBeUndefined();
    await expect(notice("?guardado=<b>hola</b>")).resolves.toBeUndefined();
  });

  it("answers not-found for an unknown player", async () => {
    await expect(
      playerHistorySections({ ...fakeDb(), slug: "no-existe" })
    ).resolves.toEqual({ kind: "not-found" });
  });

  it("answers 503 with a retry when the database fails", async () => {
    const db = fakeDb();
    db.state.fails = true;
    const logs: string[] = [];

    const result = await playerHistorySections({
      ...db,
      slug: SLUG,
      log: message => logs.push(message),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 503,
      view: { failure: "load", history: [], positions: [] },
    });
    expect(logs).toEqual(["Player history admin: read failed (Error)."]);
  });
});

describe("categoryEntryPage", () => {
  it("adds an entry and redirects to the edit page with a notice", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        since: "2027-03-01",
        categoryId: "tercera",
      }),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=categoria-agregada`,
    });
    expect(db.rows.get(SLUG)?.categories).toContainEqual({
      since: "2027-03-01",
      categoryId: "tercera",
    });
  });

  it("edits an entry's date and category", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        currentSince: "2026-08-28",
        since: "2026-09-15",
        categoryId: "segunda",
      }),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=categoria-guardada`,
    });
    expect(db.writes).toEqual([`update category ${SLUG} 2026-08-28`]);
    expect(db.rows.get(SLUG)?.categories.at(-1)).toEqual({
      since: "2026-09-15",
      categoryId: "segunda",
    });
  });

  it("refuses an invalid date with 422, keeping what was typed and writing nothing", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        since: "2026-02-30",
        categoryId: "primera",
      }),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        history: expect.any(Array),
        categoryForm: {
          values: { since: "2026-02-30", categoryId: "primera" },
          errors: [
            { field: "since", message: CATEGORY_ENTRY_MESSAGES.sinceInvalid },
          ],
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("refuses an edit that leaves the same category as its neighbour, keeping the row it edits", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        currentSince: "2026-01-01",
        since: "2026-01-01",
        categoryId: "cuarta",
      }),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        categoryForm: {
          currentSince: "2026-01-01",
          values: { since: "2026-01-01", categoryId: "cuarta" },
          errors: [{ field: "categoryId" }],
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("refuses an unknown category", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        since: "2027-01-01",
        categoryId: "quinta",
      }),
    });

    expect(result).toMatchObject({
      status: 422,
      view: {
        categoryForm: {
          errors: [
            {
              field: "categoryId",
              message: CATEGORY_ENTRY_MESSAGES.categoryUnknown,
            },
          ],
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("refuses a date taken by a racing save", async () => {
    const db = fakeDb();
    db.state.racing = true;

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        since: "2027-01-01",
        categoryId: "tercera",
      }),
    });

    expect(result).toMatchObject({
      status: 422,
      view: {
        categoryForm: {
          errors: [
            {
              field: "since",
              message: CATEGORY_ENTRY_MESSAGES.sinceTaken("01/01/2027"),
            },
          ],
        },
      },
    });
  });

  it("answers a 404 about the row (not the player) for an edit of an entry that does not exist, writing nothing", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        currentSince: "2020-01-01",
        since: "2020-01-01",
        categoryId: "primera",
      }),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 404,
      view: { slug: SLUG, rowGone: "category" },
    });
    expect(db.writes).toEqual([]);
  });

  it("answers 404 for an unknown player", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: "no-existe",
      request: post("/admin/jugadores/no-existe/categorias", {
        since: "2027-01-01",
        categoryId: "primera",
      }),
    });

    expect(result).toEqual({ kind: "not-found" });
    expect(db.writes).toEqual([]);
  });

  it("answers 503 keeping the typed values when the save fails", async () => {
    const db = fakeDb();
    db.state.failsOnWrite = true;

    const result = await categoryEntryPage({
      ...db,
      ...silent,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        since: "2027-01-01",
        categoryId: "tercera",
      }),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 503,
      view: {
        history: expect.arrayContaining([
          expect.objectContaining({ since: "2025-01-01" }),
        ]),
        categoryForm: {
          values: { since: "2027-01-01", categoryId: "tercera" },
          errors: [],
          failure: "save",
        },
      },
    });
  });

  it("answers 503 keeping the typed values when nothing can be read", async () => {
    const db = fakeDb();
    db.state.fails = true;

    const result = await categoryEntryPage({
      ...db,
      ...silent,
      slug: SLUG,
      request: post(CATEGORIES_URL, {
        currentSince: "2026-01-01",
        since: "2026-02-01",
        categoryId: "tercera",
      }),
    });

    expect(result).toMatchObject({
      status: 503,
      view: {
        failure: "load",
        categoryForm: {
          currentSince: "2026-01-01",
          values: { since: "2026-02-01", categoryId: "tercera" },
          failure: "save",
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("never writes on GET: it redirects to the edit page", async () => {
    const db = fakeDb();

    const result = await categoryEntryPage({
      ...db,
      slug: SLUG,
      request: get(`${CATEGORIES_URL}?since=2027-01-01&categoryId=primera`),
    });

    expect(result).toEqual({ kind: "redirect", location: EDIT });
    expect(db.writes).toEqual([]);
  });
});

describe("positionEntryPage", () => {
  it("adds a position and redirects with a notice", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: post(POSITIONS_URL, { year: "2027", position: "zaguero" }),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=posicion-agregada`,
    });
    expect(db.rows.get(SLUG)?.positions).toContainEqual({
      year: 2027,
      position: "zaguero",
    });
  });

  it("edits the position of a year, ignoring a posted year", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: post(POSITIONS_URL, {
        currentYear: "2025",
        year: "2030",
        position: "delantero",
      }),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=posicion-guardada`,
    });
    expect(db.writes).toEqual([`update position ${SLUG} 2025`]);
    expect(db.rows.get(SLUG)?.positions).toContainEqual({
      year: 2025,
      position: "delantero",
    });
  });

  it("refuses a year out of range and an invalid position, keeping what was typed", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: post(POSITIONS_URL, { year: "1999", position: "arquero" }),
    });

    expect(result).toMatchObject({
      status: 422,
      view: {
        positionForm: {
          values: { year: "1999", position: "arquero" },
          errors: [
            { field: "year", message: POSITION_MESSAGES.yearInvalid },
            { field: "position", message: POSITION_MESSAGES.positionInvalid },
          ],
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("refuses a year that already has a position", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: post(POSITIONS_URL, { year: "2026", position: "zaguero" }),
    });

    expect(result).toMatchObject({
      status: 422,
      view: {
        positionForm: {
          errors: [
            { field: "year", message: POSITION_MESSAGES.yearTaken(2026) },
          ],
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("answers a 404 about the row (not the player) for an edit of a year without a position", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: post(POSITIONS_URL, {
        currentYear: "2030",
        position: "zaguero",
      }),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 404,
      view: { slug: SLUG, rowGone: "position" },
    });
    expect(db.writes).toEqual([]);
  });

  it("answers 503 keeping the typed values when the save fails", async () => {
    const db = fakeDb();
    db.state.failsOnWrite = true;

    const result = await positionEntryPage({
      ...db,
      ...silent,
      slug: SLUG,
      request: post(POSITIONS_URL, { year: "2027", position: "zaguero" }),
    });

    expect(result).toMatchObject({
      status: 503,
      view: {
        positionForm: {
          values: { year: "2027", position: "zaguero" },
          failure: "save",
        },
      },
    });
  });

  it("never writes on GET: it redirects to the edit page", async () => {
    const db = fakeDb();

    const result = await positionEntryPage({
      ...db,
      slug: SLUG,
      request: get(`${POSITIONS_URL}?year=2027&position=zaguero`),
    });

    expect(result).toEqual({ kind: "redirect", location: EDIT });
    expect(db.writes).toEqual([]);
  });
});

describe("deleteCategoryPage", () => {
  const confirmUrl = (since: string) =>
    new URL(`${ORIGIN}${deleteCategoryPath(SLUG, since)}`);
  const deleteRequest = (since: string) =>
    post(deleteCategoryPath(SLUG), { since });

  it("builds the confirmation link with the entry's date", () => {
    expect(deleteCategoryPath(SLUG, "2026-08-28")).toBe(
      "/admin/jugadores/agustin-flores/categorias/borrar?desde=2026-08-28"
    );
  });

  it("asks for confirmation on GET and writes nothing", async () => {
    const db = fakeDb();
    const url = confirmUrl("2026-08-28");

    const result = await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url,
      request: get(url.pathname + url.search),
    });

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: {
        slug: SLUG,
        retryHref:
          "/admin/jugadores/agustin-flores/categorias/borrar?desde=2026-08-28",
        playerName: "Agustín Flores",
        row: {
          since: "2026-08-28",
          categoryId: "cuarta",
          categoryName: "Cuarta",
          change: "descenso",
        },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("deletes the confirmed entry and redirects with a notice", async () => {
    const db = fakeDb();

    const result = await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url: confirmUrl("2026-08-28"),
      request: deleteRequest("2026-08-28"),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=categoria-borrada`,
    });
    expect(db.rows.get(SLUG)?.categories.map(e => e.since)).toEqual([
      "2025-01-01",
      "2026-01-01",
    ]);
  });

  it("deletes the entry posted in the form, not the one in the link", async () => {
    const db = fakeDb();

    await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url: confirmUrl("2025-01-01"),
      request: deleteRequest("2026-08-28"),
    });

    expect(db.writes).toEqual([`delete category ${SLUG} 2026-08-28`]);
  });

  it("refuses a delete that leaves two equal neighbours, saying which row to fix", async () => {
    const db = fakeDb();
    const message = CATEGORY_ENTRY_MESSAGES.deleteLeavesSame(
      "Cuarta",
      "01/01/2025",
      "28/08/2026"
    );

    const confirm = await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url: confirmUrl("2026-01-01"),
      request: get(deleteCategoryPath(SLUG, "2026-01-01")),
    });
    const refused = await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url: confirmUrl("2026-01-01"),
      request: deleteRequest("2026-01-01"),
    });

    expect(confirm).toMatchObject({
      status: 200,
      view: { refusal: message },
    });
    expect(refused).toMatchObject({
      status: 422,
      view: { refusal: message, row: { since: "2026-01-01" } },
    });
    expect(db.writes).toEqual([]);
  });

  it.each([
    ["GET", "a date without an entry", "2020-01-01"],
    ["POST", "a date without an entry", "2020-01-01"],
    ["POST", "no date at all", ""],
  ])("answers 404 on %s for %s, writing nothing", async (method, _, since) => {
    const db = fakeDb();

    const result = await deleteCategoryPage({
      ...db,
      slug: SLUG,
      url: confirmUrl(since),
      request:
        method === "GET"
          ? get(deleteCategoryPath(SLUG, since))
          : deleteRequest(since),
    });

    expect(result).toEqual({ kind: "not-found" });
    expect(db.writes).toEqual([]);
  });

  it("answers 404 for an unknown player", async () => {
    const db = fakeDb();

    const result = await deleteCategoryPage({
      ...db,
      slug: "no-existe",
      url: new URL(`${ORIGIN}${deleteCategoryPath("no-existe")}`),
      request: post(deleteCategoryPath("no-existe"), { since: "2026-01-01" }),
    });

    expect(result).toEqual({ kind: "not-found" });
    expect(db.writes).toEqual([]);
  });

  it("answers 503 with a retry (not a 404) when the read fails on POST, deleting nothing", async () => {
    const db = fakeDb();
    db.state.fails = true;

    const result = await deleteCategoryPage({
      ...db,
      ...silent,
      slug: SLUG,
      url: confirmUrl("2026-08-28"),
      request: deleteRequest("2026-08-28"),
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: {
        slug: SLUG,
        retryHref:
          "/admin/jugadores/agustin-flores/categorias/borrar?desde=2026-08-28",
        failure: "load",
      },
    });
    expect(db.rows.get(SLUG)?.categories).toHaveLength(3);
  });

  it("answers 503 with the row when the delete fails", async () => {
    const db = fakeDb();
    db.state.failsOnWrite = true;

    const result = await deleteCategoryPage({
      ...db,
      ...silent,
      slug: SLUG,
      url: confirmUrl("2026-08-28"),
      request: deleteRequest("2026-08-28"),
    });

    expect(result).toMatchObject({
      status: 503,
      view: { failure: "delete", row: { since: "2026-08-28" } },
    });
  });
});

describe("deletePositionPage", () => {
  const confirmUrl = (year: number) =>
    new URL(`${ORIGIN}${deletePositionPath(SLUG, year)}`);

  it("asks for confirmation on GET and writes nothing", async () => {
    const db = fakeDb();

    const result = await deletePositionPage({
      ...db,
      slug: SLUG,
      url: confirmUrl(2025),
      request: get(deletePositionPath(SLUG, 2025)),
    });

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: {
        slug: SLUG,
        retryHref:
          "/admin/jugadores/agustin-flores/posiciones/borrar?anio=2025",
        playerName: "Agustín Flores",
        row: { year: 2025, position: "zaguero" },
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("deletes the confirmed position and redirects with a notice", async () => {
    const db = fakeDb();

    const result = await deletePositionPage({
      ...db,
      slug: SLUG,
      url: confirmUrl(2025),
      request: post(deletePositionPath(SLUG), { year: "2025" }),
    });

    expect(result).toEqual({
      kind: "redirect",
      location: `${EDIT}?guardado=posicion-borrada`,
    });
    expect(db.rows.get(SLUG)?.positions).toEqual([
      { year: 2026, position: "delantero" },
    ]);
  });

  it.each(["2030", "", "dos mil"])(
    "answers 404 for the year %j, writing nothing",
    async year => {
      const db = fakeDb();

      const result = await deletePositionPage({
        ...db,
        slug: SLUG,
        url: new URL(`${ORIGIN}${deletePositionPath(SLUG)}`),
        request: post(deletePositionPath(SLUG), { year }),
      });

      expect(result).toEqual({ kind: "not-found" });
      expect(db.writes).toEqual([]);
    }
  );

  it("answers 503 on GET when nothing can be read", async () => {
    const db = fakeDb();
    db.state.fails = true;

    const result = await deletePositionPage({
      ...db,
      ...silent,
      slug: SLUG,
      url: confirmUrl(2025),
      request: get(deletePositionPath(SLUG, 2025)),
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: {
        slug: SLUG,
        retryHref:
          "/admin/jugadores/agustin-flores/posiciones/borrar?anio=2025",
        failure: "load",
      },
    });
  });

  it("answers 503 with a retry (not a 404) when the read fails on POST, deleting nothing", async () => {
    const db = fakeDb();
    db.state.fails = true;

    const result = await deletePositionPage({
      ...db,
      ...silent,
      slug: SLUG,
      url: confirmUrl(2025),
      request: post(deletePositionPath(SLUG, 2025), { year: "2025" }),
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: {
        slug: SLUG,
        retryHref:
          "/admin/jugadores/agustin-flores/posiciones/borrar?anio=2025",
        failure: "load",
      },
    });
    expect(db.rows.get(SLUG)?.positions).toHaveLength(2);
  });

  it.each([null, "", "0x7"])(
    "answers 404 on GET for ?anio=%j without reading",
    async anio => {
      const db = fakeDb();
      db.state.fails = true;
      const path =
        anio === null
          ? deletePositionPath(SLUG)
          : `${deletePositionPath(SLUG)}?anio=${anio}`;

      const result = await deletePositionPage({
        ...db,
        ...silent,
        slug: SLUG,
        url: new URL(`${ORIGIN}${path}`),
        request: get(path),
      });

      expect(result).toEqual({ kind: "not-found" });
    }
  );
});
