import { describe, expect, it } from "vitest";

import { PLAYER_MESSAGES } from "../../domain/player-validation";
import type {
  Club,
  PlayerAdminRepository,
  PlayerListEntry,
} from "../../data/repositories/types";
import {
  editPlayerPage,
  mendozaToday,
  newPlayerPage,
  playerListPage,
} from "./players";

const ORIGIN = "https://paleta.example.com";
const CLUBS: Club[] = [
  { id: "villa-emilia", name: "Villa Emilia", logoPath: "/v.png" },
  { id: "regatas", name: "Regatas", logoPath: "/r.png" },
];
/** The clubs as the form offers them: by name. */
const CLUB_OPTIONS = [
  { id: "regatas", name: "Regatas" },
  { id: "villa-emilia", name: "Villa Emilia" },
];
const FLORES: PlayerListEntry = {
  slug: "agustin-flores",
  name: "Agustín Flores",
  clubId: "regatas",
  categorias: [
    { desde: "2026-01-01", categoria: "Cuarta" },
    { desde: "2026-08-28", categoria: "Tercera" },
  ],
};
const ASTESIANO: PlayerListEntry = {
  slug: "alma-astesiano",
  name: "Alma Astesiano",
  clubId: null,
  categorias: [],
};

/** In-memory players and clubs tables that record writes and can fail. */
function fakeDb(initial: PlayerListEntry[] = [FLORES, ASTESIANO]) {
  const rows = new Map(initial.map(player => [player.slug, { ...player }]));
  const writes: string[] = [];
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
    async create(player) {
      writes.push(`create ${player.slug}`);
      guard();
      if (rows.has(player.slug)) return "duplicate";
      rows.set(player.slug, { ...player, categorias: [] });
      return "created";
    },
    async update(player) {
      writes.push(`update ${player.slug}`);
      guard();
      const row = rows.get(player.slug);
      if (!row) return "not-found";
      rows.set(player.slug, { ...row, ...player });
      return "updated";
    },
  };
  const clubs = {
    async list() {
      guard();
      return CLUBS;
    },
  };
  return { players, clubs, rows, writes, state };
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
  const typed = { name: "Ana Díaz", clubId: "villa-emilia" };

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
  });

  it("creates a player without a club", async () => {
    const db = fakeDb();

    await newPlayerPage({
      request: post("/admin/jugadores/nuevo", { name: "Ana Díaz", clubId: "" }),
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
    const duplicate = { name: "  AGUSTIN flores ", clubId: "villa-emilia" };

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
    expect([...db.rows.keys()].filter(slug => slug === "ana-diaz")).toEqual([
      "ana-diaz",
    ]);
    expect(first).toMatchObject({ kind: "redirect" });
    expect(second).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        clubs: CLUB_OPTIONS,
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
      request: post("/admin/jugadores/nuevo", { name: " ", clubId: "" }),
      ...db,
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { name: " ", clubId: "", slug: "" },
        clubs: CLUB_OPTIONS,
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

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        clubs: [],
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
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: {
        values: { ...typed, slug: "ana-diaz" },
        clubs: CLUB_OPTIONS,
        errors: [],
        failure: "save",
      },
    });
  });

  it("shows an empty form with the clubs by name on GET", async () => {
    const db = fakeDb();

    await expect(
      newPlayerPage({ request: get("/admin/jugadores/nuevo"), ...db })
    ).resolves.toEqual({
      kind: "render",
      status: 200,
      view: {
        values: { slug: "", name: "", clubId: "" },
        clubs: CLUB_OPTIONS,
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

  it("saves the name and club and redirects to the list", async () => {
    const db = fakeDb();

    const result = await editPlayerPage({
      request: post(path, { name: "Agustín Flores Díaz", clubId: "" }),
      slug: "agustin-flores",
      ...db,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/jugadores?guardado=agustin-flores",
    });
    expect(db.rows.get("agustin-flores")).toMatchObject({
      name: "Agustín Flores Díaz",
      clubId: null,
    });
  });

  it("changes the club", async () => {
    const db = fakeDb();

    await editPlayerPage({
      request: post(path, { name: "Agustín Flores", clubId: "villa-emilia" }),
      slug: "agustin-flores",
      ...db,
    });

    expect(db.rows.get("agustin-flores")?.clubId).toBe("villa-emilia");
  });

  it("keeps the slug when the name changes, even if the form sends another one", async () => {
    const db = fakeDb();

    await editPlayerPage({
      request: post(path, {
        name: "Agustín Flores Díaz",
        clubId: "regatas",
        slug: "otro-slug",
      }),
      slug: "agustin-flores",
      ...db,
    });

    expect(db.writes).toEqual(["update agustin-flores"]);
    expect([...db.rows.keys()].sort()).toEqual([
      "agustin-flores",
      "alma-astesiano",
    ]);
  });

  it("refuses a rename to another player's name, keeps what was typed and writes nothing", async () => {
    const db = fakeDb();
    const typed = { name: "alma astesiano", clubId: "villa-emilia" };

    const result = await editPlayerPage({
      request: post(path, typed),
      slug: "agustin-flores",
      ...db,
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { ...typed, slug: "agustin-flores" },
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
    const typed = { name: "Agustín Flores Díaz", clubId: "regatas" };

    await expect(
      editPlayerPage({
        request: post(path, typed),
        slug: "agustin-flores",
        ...db,
        log,
      })
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: {
        values: { ...typed, slug: "agustin-flores" },
        clubs: [],
        errors: [],
        failure: "save",
      },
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

  it("fills the form with the stored player on GET", async () => {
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
        },
        clubs: CLUB_OPTIONS,
        errors: [],
      },
    });
  });

  it("offers a retry when the player cannot be loaded", async () => {
    const db = fakeDb();
    db.state.fails = true;

    await expect(
      editPlayerPage({ request: get(path), slug: "agustin-flores", ...db, log })
    ).resolves.toEqual({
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
  it("lists players by name with their club and today's category", async () => {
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
          },
          {
            slug: "alma-astesiano",
            nombreOficial: "Alma Astesiano",
            clubName: undefined,
            categoria: undefined,
          },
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
