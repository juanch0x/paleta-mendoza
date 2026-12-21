import { describe, expect, it } from "vitest";

import { OFFICIAL_MESSAGES } from "../../domain/player-official-change";
import type { OfficialWrites } from "../../domain/player-official-change";
import { filterPlayerList, NOT_LOADED } from "../../domain/player-search";
import { PLAYER_MESSAGES } from "../../domain/player-validation";
import type {
  Category,
  Club,
  PlayerAdminRepository,
  PlayerListEntry,
  PlayerOfficialRows,
} from "../../data/repositories/types";
import {
  editPlayerPage,
  mendozaToday,
  newPlayerPage,
  playerListPage,
} from "./players";

const ORIGIN = "https://paleta.example.com";
const TODAY = "2026-12-08";
const CLUBS: Club[] = [
  { id: "villa-emilia", name: "Villa Emilia", logoPath: "/v.png" },
  { id: "regatas", name: "Regatas", logoPath: "/r.png" },
];
/** The clubs as the form offers them: by name. */
const CLUB_OPTIONS = [
  { id: "regatas", name: "Regatas" },
  { id: "villa-emilia", name: "Villa Emilia" },
];
// Unordered on purpose: the form orders them by `sortOrder`.
const CATEGORIES: Category[] = [
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
];
const CATEGORY_OPTIONS = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
];
const FLORES: PlayerListEntry = {
  slug: "agustin-flores",
  name: "Agustín Flores",
  clubId: "regatas",
  categorias: [
    { desde: "2026-01-01", categoria: "Cuarta" },
    { desde: "2026-08-28", categoria: "Tercera" },
  ],
  posiciones: [{ anio: 2025, posicion: "zaguero" }],
};
/** Cuarta, promoted to Tercera; zaguero since 2025. */
const FLORES_ROWS: PlayerOfficialRows = {
  categories: [
    { since: "2026-01-01", categoryId: "cuarta" },
    { since: "2026-08-28", categoryId: "tercera" },
  ],
  positions: [{ year: 2025, position: "zaguero" }],
};
const ASTESIANO: PlayerListEntry = {
  slug: "alma-astesiano",
  name: "Alma Astesiano",
  clubId: null,
  categorias: [],
  posiciones: [],
};
/**
 * Flores's official fields as the edit form loads them: the latest category
 * and the position.
 */
const LOADED = { categoryId: "tercera", position: "zaguero" };
/** A new player's official fields as the form loads them. */
const EMPTY_OFFICIAL = { categoryId: "", position: "" };

/** In-memory players tables that record writes and can fail. */
function fakeDb(
  initial: PlayerListEntry[] = [FLORES, ASTESIANO],
  floresRows: PlayerOfficialRows = FLORES_ROWS
) {
  const rows = new Map(initial.map(player => [player.slug, { ...player }]));
  const official = new Map<string, PlayerOfficialRows>([
    ["agustin-flores", floresRows],
    ["alma-astesiano", { categories: [], positions: [] }],
  ]);
  const writes: string[] = [];
  /** The category and position writes of each save, by slug. */
  const officialWrites: Record<string, OfficialWrites | undefined> = {};
  const state = { fails: false };
  const guard = () => {
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const players: PlayerAdminRepository = {
    async list() {
      guard();
      return [...rows.values()].sort((a, b) =>
        a.name.localeCompare(b.name, "es")
      );
    },
    async get(slug) {
      guard();
      const row = rows.get(slug);
      return row && { slug: row.slug, name: row.name, clubId: row.clubId };
    },
    async official(slug) {
      guard();
      return rows.has(slug) ? official.get(slug) : undefined;
    },
    async create(player, writesOf) {
      writes.push(`create ${player.slug}`);
      guard();
      if (rows.has(player.slug)) return "duplicate";
      rows.set(player.slug, { ...player, categorias: [], posiciones: [] });
      officialWrites[player.slug] = writesOf;
      return "created";
    },
    async update(player, writesOf) {
      writes.push(`update ${player.slug}`);
      guard();
      const row = rows.get(player.slug);
      if (!row) return "not-found";
      rows.set(player.slug, { ...row, ...player });
      officialWrites[player.slug] = writesOf;
      return "updated";
    },
  };
  const clubs = {
    async list() {
      guard();
      return CLUBS;
    },
  };
  const categories = {
    async list() {
      guard();
      return CATEGORIES;
    },
  };
  return {
    players,
    clubs,
    categories,
    today: TODAY,
    rows,
    writes,
    officialWrites,
    state,
  };
}

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);

const logs: string[] = [];
const log = (message: string) => logs.push(message);

describe("newPlayerPage", () => {
  const typed = { name: "Ana Díaz", clubId: "villa-emilia", ...EMPTY_OFFICIAL };

  it("creates a valid player and redirects to the list", async () => {
    const db = fakeDb();

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", typed),
      ...db,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/jugadores?creado=ana-diaz",
    });
    expect(db.rows.get("ana-diaz")).toMatchObject({
      slug: "ana-diaz",
      name: "Ana Díaz",
      clubId: "villa-emilia",
    });
    expect(db.officialWrites["ana-diaz"]).toEqual({});
  });

  it("creates a player with their first category and position, without confirmation", async () => {
    const db = fakeDb();

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", {
        ...typed,
        categoryId: "cuarta",
        position: "zaguero",
      }),
      ...db,
    });

    expect(result).toMatchObject({ kind: "redirect" });
    expect(db.officialWrites["ana-diaz"]).toEqual({
      category: { kind: "insert", row: { since: TODAY, categoryId: "cuarta" } },
      position: { kind: "upsert", row: { year: 2026, position: "zaguero" } },
    });
  });

  it("refuses an unknown category or position on create, keeping what was typed", async () => {
    const db = fakeDb();
    const fields = { ...typed, categoryId: "quinta", position: "arquero" };

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", fields),
      ...db,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { ...fields, slug: "ana-diaz" },
        errors: [
          { field: "categoryId", message: OFFICIAL_MESSAGES.categoryUnknown },
          { field: "position", message: OFFICIAL_MESSAGES.positionInvalid },
        ],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("creates a player without a club", async () => {
    const db = fakeDb();

    await newPlayerPage({
      request: post("/admin/jugadores/nuevo", { ...typed, clubId: "" }),
      ...db,
    });

    expect(db.rows.get("ana-diaz")?.clubId).toBeNull();
  });

  it("ignores a posted slug and derives it from the name", async () => {
    const db = fakeDb();

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", { ...typed, slug: "otro-slug" }),
      ...db,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/jugadores?creado=ana-diaz",
    });
    expect(db.rows.has("otro-slug")).toBe(false);
  });

  it("refuses a duplicate name, links the existing player, keeps what was typed and writes nothing", async () => {
    const db = fakeDb();
    const duplicate = {
      ...typed,
      name: "  AGUSTIN flores ",
      clubId: "villa-emilia",
    };

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", duplicate),
      ...db,
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { ...duplicate, slug: "agustin-flores" },
        clubs: CLUB_OPTIONS,
        categories: CATEGORY_OPTIONS,
        today: TODAY,
        year: 2026,
        errors: [
          {
            field: "name",
            message: PLAYER_MESSAGES.nameTaken,
            existing: { slug: "agustin-flores", name: "Agustín Flores" },
          },
        ],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("gives one player and one duplicate error when two creates of the same name race", async () => {
    const db = fakeDb();
    const create = () =>
      newPlayerPage({ request: post("/admin/jugadores/nuevo", typed), ...db });

    // Both requests read the players before either inserts.
    const [first, second] = await Promise.all([create(), create()]);

    expect(db.writes).toEqual(["create ana-diaz", "create ana-diaz"]);
    expect(first).toMatchObject({ kind: "redirect" });
    expect(second).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        errors: [
          {
            field: "name",
            message: PLAYER_MESSAGES.nameTaken,
            existing: { slug: "ana-diaz", name: "Ana Díaz" },
          },
        ],
      },
    });
  });

  it("refuses an empty name without writing", async () => {
    const db = fakeDb();

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", { ...typed, name: " " }),
      ...db,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "name", message: PLAYER_MESSAGES.nameRequired }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("refuses an unknown club without writing", async () => {
    const db = fakeDb();

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", {
        ...typed,
        clubId: "no-existe",
      }),
      ...db,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "clubId", message: PLAYER_MESSAGES.clubUnknown }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("shows a retryable error and keeps the values when the database fails", async () => {
    const db = fakeDb();
    db.state.fails = true;
    logs.length = 0;

    const result = await newPlayerPage({
      request: post("/admin/jugadores/nuevo", typed),
      ...db,
      log,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 503,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        errors: [],
        failure: "save",
      },
    });
    // The log names the error type, never its message.
    expect(logs.join("\n")).not.toContain("network connection lost");

    // Retrying the same submission once the database is back works.
    db.state.fails = false;
    await expect(
      newPlayerPage({ request: post("/admin/jugadores/nuevo", typed), ...db })
    ).resolves.toMatchObject({ kind: "redirect" });
  });

  it("shows a retryable error when the insert itself fails", async () => {
    const db = fakeDb();
    db.players.create = async () => {
      throw new Error("D1_ERROR");
    };

    await expect(
      newPlayerPage({
        request: post("/admin/jugadores/nuevo", typed),
        ...db,
        log,
      })
    ).resolves.toMatchObject({
      kind: "render",
      status: 503,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        clubs: CLUB_OPTIONS,
        failure: "save",
      },
    });
  });

  it("shows an empty form with clubs by name and categories by order on GET", async () => {
    const db = fakeDb();

    await expect(
      newPlayerPage({ request: get("/admin/jugadores/nuevo"), ...db })
    ).resolves.toEqual({
      kind: "render",
      status: 200,
      view: {
        values: { slug: "", name: "", clubId: "", ...EMPTY_OFFICIAL },
        clubs: CLUB_OPTIONS,
        categories: CATEGORY_OPTIONS,
        today: TODAY,
        year: 2026,
        errors: [],
      },
    });
  });

  it("offers a retry when the clubs cannot be loaded on GET", async () => {
    const db = fakeDb();
    db.state.fails = true;

    await expect(
      newPlayerPage({ request: get("/admin/jugadores/nuevo"), ...db, log })
    ).resolves.toMatchObject({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("editPlayerPage", () => {
  const path = "/admin/jugadores/agustin-flores/editar";
  // The form posts `hoy`, the day its confirmation was planned on.
  const edit = (fields: Record<string, string>, db = fakeDb(), today = TODAY) =>
    editPlayerPage({
      request: post(path, {
        name: "Agustín Flores",
        clubId: "regatas",
        ...LOADED,
        hoy: TODAY,
        ...fields,
      }),
      slug: "agustin-flores",
      ...db,
      today,
    });

  it("saves the name and club and redirects to the list, writing no history when category and position are kept", async () => {
    const db = fakeDb();

    const result = await edit({ name: "Agustín Flores Díaz", clubId: "" }, db);

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/jugadores?guardado=agustin-flores",
    });
    expect(db.rows.get("agustin-flores")).toMatchObject({
      name: "Agustín Flores Díaz",
      clubId: null,
    });
    expect(db.officialWrites["agustin-flores"]).toEqual({});
  });

  it("changes the club", async () => {
    const db = fakeDb();

    await edit({ clubId: "villa-emilia" }, db);

    expect(db.rows.get("agustin-flores")?.clubId).toBe("villa-emilia");
  });

  it("keeps the slug when the name changes, even if the form sends another one", async () => {
    const db = fakeDb();

    await edit({ name: "Agustín Flores Díaz", slug: "otro-slug" }, db);

    expect(db.writes).toEqual(["update agustin-flores"]);
    expect([...db.rows.keys()].sort()).toEqual([
      "agustin-flores",
      "alma-astesiano",
    ]);
  });

  it("asks for confirmation of a category change and writes nothing until confirmed", async () => {
    const db = fakeDb();
    const typed = { categoryId: "segunda" };

    const result = await edit(typed, db);

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        values: { ...LOADED, ...typed, name: "Agustín Flores" },
        confirm: [
          "Vas a registrar un ascenso de Tercera a Segunda a partir de hoy.",
          "Esto queda guardado en el historial del jugador y cambia en qué tabla anual aparece. Cambiá la categoría solo si el jugador ascendió o descendió.",
        ],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("saves a confirmed category change as a new row from today in the same save as the player", async () => {
    const db = fakeDb();

    const result = await edit({ categoryId: "segunda", confirmar: "1" }, db);

    expect(result).toMatchObject({ kind: "redirect" });
    expect(db.writes).toEqual(["update agustin-flores"]);
    expect(db.officialWrites["agustin-flores"]).toEqual({
      category: {
        kind: "insert",
        row: { since: TODAY, categoryId: "segunda" },
      },
    });
  });

  it("asks once for a category and a position change together", async () => {
    const result = await edit({
      categoryId: "primera",
      position: "delantero",
    });

    expect(result).toMatchObject({
      view: {
        confirm: [
          "Vas a registrar un ascenso de Tercera a Primera a partir de hoy.",
          expect.stringContaining("tabla anual"),
          "Vas a cambiar la posición de Zaguero a Delantero desde 2026.",
          "Esto queda guardado en el historial del jugador. Cambiá la posición solo al comenzar el año, si el jugador va a jugar de delantero en el circuito de la FMP.",
        ],
      },
    });
  });

  it("saves a confirmed position change as this year's row", async () => {
    const db = fakeDb();

    await edit({ position: "delantero", confirmar: "1" }, db);

    expect(db.officialWrites["agustin-flores"]).toEqual({
      position: { kind: "upsert", row: { year: 2026, position: "delantero" } },
    });
  });

  it("goes back to the form from the confirmation page keeping what was typed, without saving", async () => {
    const db = fakeDb();
    const typed = { categoryId: "segunda" };

    const result = await edit({ ...typed, volver: "1" }, db);

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: { values: { ...LOADED, ...typed }, errors: [] },
    });
    expect(result.kind === "render" && result.view.confirm).toBeUndefined();
    expect(db.writes).toEqual([]);
  });

  it("records going back to the previous category on a later day as a new row", async () => {
    const db = fakeDb();

    const result = await edit({ categoryId: "cuarta" }, db);
    expect(result).toMatchObject({
      view: {
        confirm: [
          "Vas a registrar un descenso de Tercera a Cuarta a partir de hoy.",
          expect.stringContaining("tabla anual"),
        ],
      },
    });

    await edit({ categoryId: "cuarta", confirmar: "1" }, db);
    expect(db.officialWrites["agustin-flores"]).toEqual({
      category: { kind: "insert", row: { since: TODAY, categoryId: "cuarta" } },
    });
  });

  describe("after a category change saved today", () => {
    // Promoted from Tercera to Segunda earlier today.
    const promotedToday: PlayerOfficialRows = {
      ...FLORES_ROWS,
      categories: [
        ...FLORES_ROWS.categories,
        { since: TODAY, categoryId: "segunda" },
      ],
    };

    it("changes today's row instead of adding a second one", async () => {
      const db = fakeDb(undefined, promotedToday);

      const result = await edit({ categoryId: "primera" }, db);
      expect(result).toMatchObject({
        view: {
          confirm: [
            "Vas a registrar un ascenso de Tercera a Primera a partir de hoy.",
            expect.stringContaining("tabla anual"),
          ],
        },
      });

      await edit({ categoryId: "primera", confirmar: "1" }, db);
      expect(db.officialWrites["agustin-flores"]).toEqual({
        category: {
          kind: "update",
          since: TODAY,
          categoryId: "primera",
        },
      });
    });

    it("asks to undo it when going back to the previous category, and deletes today's row", async () => {
      const db = fakeDb(undefined, promotedToday);

      const result = await edit({ categoryId: "tercera" }, db);
      expect(result).toMatchObject({
        status: 200,
        view: {
          confirm: [
            "Vas a deshacer el cambio a Segunda registrado hoy. Vuelve a figurar en Tercera.",
            expect.stringContaining("tabla anual"),
          ],
        },
      });
      expect(db.writes).toEqual([]);

      await edit({ categoryId: "tercera", confirmar: "1" }, db);
      expect(db.officialWrites["agustin-flores"]).toEqual({
        category: { kind: "delete", since: TODAY },
      });
    });
  });

  describe("when the day changes between the confirmation and the save", () => {
    const TOMORROW = "2026-12-09";

    it("writes nothing and asks again when a confirmed same-day undo arrives the next day", async () => {
      const db = fakeDb(undefined, {
        ...FLORES_ROWS,
        categories: [
          ...FLORES_ROWS.categories,
          { since: TODAY, categoryId: "segunda" },
        ],
      });

      // Confirmed on TODAY as an undo of today's Segunda; saved on TOMORROW,
      // when going back to Tercera is a new descenso.
      const result = await edit(
        { categoryId: "tercera", confirmar: "1", hoy: TODAY },
        db,
        TOMORROW
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          today: TOMORROW,
          confirm: [
            "Vas a registrar un descenso de Segunda a Tercera a partir de hoy.",
            expect.stringContaining("tabla anual"),
          ],
        },
      });
      expect(db.writes).toEqual([]);
    });

    it("writes nothing and asks again when a confirmed position change arrives in the next year", async () => {
      const db = fakeDb();

      const result = await edit(
        { position: "delantero", confirmar: "1", hoy: "2026-12-31" },
        db,
        "2027-01-01"
      );

      expect(result).toMatchObject({
        status: 200,
        view: {
          year: 2027,
          confirm: [
            "Vas a cambiar la posición de Zaguero a Delantero desde 2027.",
            expect.stringContaining("circuito de la FMP"),
          ],
        },
      });
      expect(db.writes).toEqual([]);
    });

    it("writes nothing and asks again when a confirmed save has no day", async () => {
      const db = fakeDb();

      const result = await edit(
        { categoryId: "segunda", confirmar: "1", hoy: "" },
        db
      );

      expect(result).toMatchObject({
        status: 200,
        view: {
          confirm: [
            "Vas a registrar un ascenso de Tercera a Segunda a partir de hoy.",
            expect.stringContaining("tabla anual"),
          ],
        },
      });
      expect(db.writes).toEqual([]);
    });

    it("saves a change of name alone, with no category or position change to confirm", async () => {
      const db = fakeDb();

      await edit({ name: "Agustín Flores Díaz", hoy: "" }, db, TOMORROW);

      expect(db.writes).toEqual(["update agustin-flores"]);
      expect(db.officialWrites["agustin-flores"]).toEqual({});
    });
  });

  it("ignores a since date posted by an old cached form: the change is dated today", async () => {
    const db = fakeDb();

    await edit(
      { categoryId: "segunda", since: "2026-02-01", confirmar: "1" },
      db
    );

    expect(db.officialWrites["agustin-flores"]).toEqual({
      category: {
        kind: "insert",
        row: { since: TODAY, categoryId: "segunda" },
      },
    });
  });

  it("shows name and category errors together, keeping what was typed", async () => {
    const result = await edit({ name: "", categoryId: "quinta" });

    expect(result).toMatchObject({
      status: 422,
      view: {
        values: { name: "", categoryId: "quinta" },
        errors: [
          { field: "name", message: PLAYER_MESSAGES.nameRequired },
          { field: "categoryId", message: OFFICIAL_MESSAGES.categoryUnknown },
        ],
      },
    });
  });

  it("refuses a rename to another player's name, keeps what was typed and writes nothing", async () => {
    const db = fakeDb();
    const typed = { name: "alma astesiano", clubId: "villa-emilia" };

    const result = await edit(typed, db);

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { ...LOADED, ...typed, slug: "agustin-flores" },
        clubs: CLUB_OPTIONS,
        errors: [
          {
            field: "name",
            message: PLAYER_MESSAGES.nameTaken,
            existing: { slug: "alma-astesiano", name: "Alma Astesiano" },
          },
        ],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("shows a retryable error and keeps the values when the database fails", async () => {
    const db = fakeDb();
    db.state.fails = true;
    const typed = { name: "Agustín Flores Díaz", categoryId: "segunda" };

    await expect(edit({ ...typed }, db)).resolves.toMatchObject({
      kind: "render",
      status: 503,
      view: {
        values: { ...LOADED, ...typed, slug: "agustin-flores" },
        clubs: [],
        errors: [],
        failure: "save",
      },
    });
  });

  it("shows a retryable error when the save itself fails", async () => {
    const db = fakeDb();
    db.players.update = async () => {
      throw new Error("D1_ERROR");
    };

    await expect(
      editPlayerPage({
        request: post(path, {
          name: "Agustín Flores",
          clubId: "regatas",
          ...LOADED,
          position: "delantero",
          confirmar: "1",
          hoy: TODAY,
        }),
        slug: "agustin-flores",
        ...db,
        log,
      })
    ).resolves.toMatchObject({
      status: 503,
      view: { values: { position: "delantero" }, failure: "save" },
    });
  });

  it("answers 404 for a player who does not exist, before validating the form", async () => {
    const db = fakeDb();

    await expect(
      editPlayerPage({
        request: post("/admin/jugadores/nadie/editar", {
          name: "",
          clubId: "",
        }),
        slug: "nadie",
        ...db,
      })
    ).resolves.toEqual({ kind: "not-found" });
    await expect(
      editPlayerPage({
        request: get("/admin/jugadores/nadie/editar"),
        slug: "nadie",
        ...db,
      })
    ).resolves.toEqual({ kind: "not-found" });
    expect(db.writes).toEqual([]);
  });

  it("fills the form on GET: the latest category and this year's position", async () => {
    const db = fakeDb();

    await expect(
      editPlayerPage({ request: get(path), slug: "agustin-flores", ...db })
    ).resolves.toEqual({
      kind: "render",
      status: 200,
      view: {
        values: {
          slug: "agustin-flores",
          name: "Agustín Flores",
          clubId: "regatas",
          ...LOADED,
        },
        clubs: CLUB_OPTIONS,
        categories: CATEGORY_OPTIONS,
        current: { categoryId: "tercera", position: "zaguero" },
        rows: FLORES_ROWS,
        today: TODAY,
        year: 2026,
        errors: [],
      },
    });
  });

  it("offers no category or position for a player without them", async () => {
    const db = fakeDb();

    await expect(
      editPlayerPage({
        request: get("/admin/jugadores/alma-astesiano/editar"),
        slug: "alma-astesiano",
        ...db,
      })
    ).resolves.toMatchObject({
      view: {
        values: { categoryId: "", position: "" },
        current: { categoryId: "", position: "" },
      },
    });
  });

  it("offers a retry when the player cannot be loaded", async () => {
    const db = fakeDb();
    db.state.fails = true;

    await expect(
      editPlayerPage({ request: get(path), slug: "agustin-flores", ...db, log })
    ).resolves.toMatchObject({
      kind: "render",
      status: 503,
      view: {
        values: { slug: "agustin-flores", name: "", clubId: "" },
        clubs: [],
        errors: [],
        failure: "load",
      },
    });
  });
});

describe("playerListPage", () => {
  it("lists players by name with their club, today's category and this year's position", async () => {
    const db = fakeDb();

    await expect(
      playerListPage({
        url: new URL(
          `${ORIGIN}/admin/jugadores?guardado=agustin-flores&creado=falso`
        ),
        ...db,
        today: "2026-08-27",
      })
    ).resolves.toEqual({
      kind: "render",
      status: 200,
      view: {
        players: [
          {
            slug: "agustin-flores",
            nombreOficial: "Agustín Flores",
            clubName: "Regatas",
            categoria: "Cuarta",
            categoryId: "cuarta",
            posicion: "zaguero",
          },
          {
            slug: "alma-astesiano",
            nombreOficial: "Alma Astesiano",
            clubName: undefined,
            categoria: undefined,
            categoryId: undefined,
            posicion: undefined,
          },
        ],
        categories: [
          { id: "primera", name: "Primera" },
          { id: "segunda", name: "Segunda" },
          { id: "tercera", name: "Tercera" },
          { id: "cuarta", name: "Cuarta" },
        ],
        savedSlug: "agustin-flores",
        createdSlug: undefined,
      },
    });
  });

  it("uses the category in effect on the given day", async () => {
    const db = fakeDb();

    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...db,
      today: "2026-08-28",
    });

    expect(result).toMatchObject({
      view: { players: [{ categoria: "Tercera" }, {}] },
    });
  });

  it("carries the position of an earlier year into this year", async () => {
    // Flores's only position row is from 2025; the list is read in 2026.
    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...fakeDb(),
      today: "2026-12-21",
    });

    expect(result).toMatchObject({
      view: { players: [{ posicion: "zaguero" }, { posicion: undefined }] },
    });
  });

  it("offers the categories from the database, highest first", async () => {
    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...fakeDb(),
    });

    expect(result).toMatchObject({
      view: {
        categories: [
          { id: "primera", name: "Primera" },
          { id: "segunda", name: "Segunda" },
          { id: "tercera", name: "Tercera" },
          { id: "cuarta", name: "Cuarta" },
        ],
      },
    });
  });

  it("still lists the players, with no category options, when the categories cannot be read", async () => {
    logs.length = 0;
    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...fakeDb(),
      categories: {
        async list() {
          throw new Error("D1_ERROR: SELECT secret FROM categories");
        },
      },
      today: "2026-08-28",
      log,
    });

    expect(result).toMatchObject({
      status: 200,
      view: {
        players: [
          { slug: "agustin-flores", categoryId: "tercera" },
          { slug: "alma-astesiano" },
        ],
        categories: [],
      },
    });
    expect(logs).toEqual(["Players admin: category list failed (Error)."]);
  });

  it("filters a promoted player by today's category only", async () => {
    // Flores was Cuarta and is Tercera since 2026-08-28.
    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...fakeDb(),
      today: "2026-09-01",
    });
    if (result.kind !== "render" || !("players" in result.view)) {
      throw new Error("expected the list");
    }
    const players = result.view.players;
    const slugsIn = (categoryId: string) =>
      filterPlayerList(players, { query: "", categoryId, posicion: "" }).map(
        p => p.slug
      );

    expect(slugsIn("cuarta")).toEqual([]);
    expect(slugsIn("tercera")).toEqual(["agustin-flores"]);
  });

  it("does not list as Sin cargar a player whose only rows are dated in the future", async () => {
    // `categoryOn` and `positionIn` fall back to the first entry: "Sin
    // cargar" means no row at all.
    const futuro: PlayerListEntry = {
      slug: "bruno-futuro",
      name: "Bruno Futuro",
      clubId: null,
      categorias: [{ desde: "2027-03-01", categoria: "Segunda" }],
      posiciones: [{ anio: 2027, posicion: "delantero" }],
    };
    const result = await playerListPage({
      url: new URL(`${ORIGIN}/admin/jugadores`),
      ...fakeDb([futuro]),
      today: "2026-12-21",
    });

    expect(result).toMatchObject({
      view: {
        players: [
          {
            slug: "bruno-futuro",
            categoria: "Segunda",
            categoryId: "segunda",
            posicion: "delantero",
          },
        ],
      },
    });
    if (result.kind !== "render" || !("players" in result.view)) return;
    expect(
      filterPlayerList(result.view.players, {
        query: "",
        categoryId: NOT_LOADED,
        posicion: NOT_LOADED,
      })
    ).toEqual([]);
  });

  describe("archive player check", () => {
    const problems = [
      {
        slug: "clausura-regatas-2026",
        nombre: "Clausura Regatas 2026",
        problems: ["la pareja 3A-1 referencia al jugador desconocido nadie."],
      },
    ];
    const list = (archiveCheck: () => Promise<typeof problems>) =>
      playerListPage({
        url: new URL(`${ORIGIN}/admin/jugadores`),
        ...fakeDb(),
        archiveCheck,
        log,
      });

    it("shows the banner with each tournament and its problems", async () => {
      const result = await list(async () => problems);

      expect(result).toMatchObject({
        status: 200,
        view: {
          players: [{ slug: "agustin-flores" }, { slug: "alma-astesiano" }],
          archiveCheck: { kind: "problems", tournaments: problems },
        },
      });
    });

    it("shows no banner when no archive has a problem", async () => {
      const result = await list(async () => []);

      expect(result.kind === "render" && result.view).not.toHaveProperty(
        "archiveCheck.kind"
      );
      expect(result).toMatchObject({ status: 200 });
    });

    it("still lists the players, with a notice, when the check fails", async () => {
      logs.length = 0;
      const result = await list(async () => {
        throw new Error("D1_ERROR: SELECT secret FROM players");
      });

      expect(result).toMatchObject({
        status: 200,
        view: {
          players: [{ slug: "agustin-flores" }, { slug: "alma-astesiano" }],
          archiveCheck: { kind: "failed" },
        },
      });
      expect(logs).toEqual(["Players admin: archive check failed (Error)."]);
    });
  });

  it("offers a retry when the list cannot be loaded", async () => {
    const db = fakeDb();
    db.state.fails = true;

    await expect(
      playerListPage({ url: new URL(`${ORIGIN}/admin/jugadores`), ...db, log })
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("mendozaToday", () => {
  it("uses the Mendoza date, not UTC", () => {
    // 01:30 UTC on Jan 1 is still Dec 31 in Mendoza (UTC-3).
    expect(mendozaToday(new Date("2027-01-01T01:30:00Z"))).toBe("2026-12-31");
  });
});

describe("GET never writes", () => {
  // Even a GET carrying every field (as a query string) must not save.
  const query = new URLSearchParams({
    slug: "nuevo",
    name: "Nuevo Jugador",
    clubId: "regatas",
    categoryId: "primera",
    position: "delantero",
    confirmar: "1",
    hoy: TODAY,
  });

  it.each(["GET", "HEAD", "OPTIONS"])(
    "%s on the new-player, edit and list pages only reads",
    async method => {
      const db = fakeDb();
      const request = (path: string) =>
        new Request(`${ORIGIN}${path}?${query}`, { method });

      await newPlayerPage({
        request: request("/admin/jugadores/nuevo"),
        ...db,
      });
      await editPlayerPage({
        request: request("/admin/jugadores/agustin-flores/editar"),
        slug: "agustin-flores",
        ...db,
      });
      await playerListPage({
        url: new URL(`${ORIGIN}/admin/jugadores?${query}`),
        ...db,
      });

      expect(db.writes).toEqual([]);
      expect([...db.rows.values()]).toEqual([FLORES, ASTESIANO]);
    }
  );
});
