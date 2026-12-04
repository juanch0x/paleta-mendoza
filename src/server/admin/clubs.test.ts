import { describe, expect, it } from "vitest";

import { CLUB_MESSAGES } from "../../domain/club-validation";
import type { Club, ClubAdminRepository } from "../../data/repositories/types";
import { clubListPage, editClubPage, newClubPage } from "./clubs";

const ORIGIN = "https://paleta.example.com";
const LOGOS = ["/images/clubs/regatas.png", "/images/clubs/villa-emilia.png"];
const REGATAS: Club = {
  id: "regatas",
  name: "Regatas",
  logoPath: "/images/clubs/regatas.png",
};

/** An in-memory clubs table that records writes and can be told to fail. */
function fakeClubs(initial: Club[] = [REGATAS]) {
  const rows = new Map(initial.map(club => [club.id, { ...club }]));
  const writes: string[] = [];
  const state = { fails: false };
  const guard = () => {
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const repository: ClubAdminRepository = {
    async list() {
      guard();
      return [...rows.values()].sort((a, b) => a.id.localeCompare(b.id));
    },
    async get(id) {
      guard();
      return rows.get(id);
    },
    async create(club) {
      writes.push(`create ${club.id}`);
      guard();
      if (rows.has(club.id)) return "duplicate";
      rows.set(club.id, { ...club });
      return "created";
    },
    async update(club) {
      writes.push(`update ${club.id}`);
      guard();
      if (!rows.has(club.id)) return "not-found";
      rows.set(club.id, { ...club });
      return "updated";
    },
  };
  return { repository, rows, writes, state };
}

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);

const logs: string[] = [];
const log = (message: string) => logs.push(message);

const newClub = {
  id: "villa-emilia",
  name: "Villa Emilia",
  logoPath: "/images/clubs/villa-emilia.png",
};

describe("newClubPage", () => {
  it("creates a valid club and redirects to the list", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", newClub),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/clubes?creado=villa-emilia",
    });
    expect(db.rows.get("villa-emilia")).toEqual(newClub);
  });

  it("ignores a posted id and derives it from the name", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", {
        id: "otro-id",
        name: "Club Social Maipú",
        logoPath: LOGOS[0],
      }),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/clubes?creado=club-social-maipu",
    });
    expect([...db.rows.keys()].sort()).toEqual([
      "club-social-maipu",
      "regatas",
    ]);
  });

  it("rejects a name equivalent to an existing club and keeps what was typed", async () => {
    const db = fakeClubs();
    const typed = { name: "  REGATÁS! ", logoPath: LOGOS[1] };

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", typed),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { ...typed, id: "regatas" },
        errors: [{ field: "name", message: CLUB_MESSAGES.nameTaken }],
      },
    });
    expect(db.writes).toEqual([]);
    expect(db.rows.get("regatas")).toEqual(REGATAS);
  });

  it("rejects an equivalent name saved between the check and the insert", async () => {
    const db = fakeClubs();
    const list = db.repository.list;
    // The id is free when checked, then taken by another save.
    db.repository.list = async () => {
      const clubs = await list();
      db.rows.set(newClub.id, { ...newClub, name: "Otro" });
      return clubs;
    };

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", newClub),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "name", message: CLUB_MESSAGES.nameTaken }],
      },
    });
  });

  it("rejects a name without letters or digits without writing", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", { ...newClub, name: "🏓 ¡!" }),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { id: "", name: "🏓 ¡!" },
        errors: [{ field: "name", message: CLUB_MESSAGES.nameWithoutLetters }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("rejects a missing name without writing", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", { ...newClub, name: "  " }),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("rejects a logo that is not in the list without writing", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", {
        ...newClub,
        logoPath: "/images/otro.png",
      }),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "logoPath", message: CLUB_MESSAGES.logoUnknown }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("shows a retryable error and keeps the values when the database fails", async () => {
    const db = fakeClubs();
    db.state.fails = true;
    logs.length = 0;

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", newClub),
      clubs: db.repository,
      logoPaths: LOGOS,
      log,
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: { values: newClub, errors: [], failure: "save" },
    });
    // The log names the error type, never its message.
    expect(logs.join("\n")).not.toContain("network connection lost");

    // Retrying the same submission once the database is back works.
    db.state.fails = false;
    await expect(
      newClubPage({
        request: post("/admin/clubes/nuevo", newClub),
        clubs: db.repository,
        logoPaths: LOGOS,
      })
    ).resolves.toMatchObject({ kind: "redirect" });
  });

  it("shows a retryable error when the insert itself fails", async () => {
    const db = fakeClubs();
    db.repository.create = async () => {
      throw new Error("D1_ERROR");
    };

    const result = await newClubPage({
      request: post("/admin/clubes/nuevo", newClub),
      clubs: db.repository,
      logoPaths: LOGOS,
      log,
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: { values: newClub, errors: [], failure: "save" },
    });
  });

  it("shows an empty form on GET", async () => {
    const db = fakeClubs();

    const result = await newClubPage({
      request: get("/admin/clubes/nuevo"),
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: { values: { id: "", name: "", logoPath: "" }, errors: [] },
    });
  });
});

describe("editClubPage", () => {
  const changes = {
    name: "Regatas Mendoza",
    logoPath: "/images/clubs/villa-emilia.png",
  };

  it("saves the name and logo and redirects to the list", async () => {
    const db = fakeClubs();

    const result = await editClubPage({
      request: post("/admin/clubes/regatas/editar", changes),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/clubes?guardado=regatas",
    });
    expect(db.rows.get("regatas")).toEqual({ id: "regatas", ...changes });
  });

  it("keeps the id from the URL even if the form sends another one", async () => {
    const db = fakeClubs();

    await editClubPage({
      request: post("/admin/clubes/regatas/editar", {
        ...changes,
        id: "otro-club",
      }),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect([...db.rows.keys()]).toEqual(["regatas"]);
    expect(db.rows.get("regatas")).toEqual({ id: "regatas", ...changes });
  });

  it("rejects a missing name and keeps what was typed", async () => {
    const db = fakeClubs();

    const result = await editClubPage({
      request: post("/admin/clubes/regatas/editar", { ...changes, name: "" }),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        values: { id: "regatas", ...changes, name: "" },
        errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
      },
    });
    expect(db.writes).toEqual([]);
  });

  it("shows a retryable error and keeps the values when the database fails", async () => {
    const db = fakeClubs();
    db.state.fails = true;

    const result = await editClubPage({
      request: post("/admin/clubes/regatas/editar", changes),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
      log,
    });

    expect(result).toEqual({
      kind: "render",
      status: 503,
      view: {
        values: { id: "regatas", ...changes },
        errors: [],
        failure: "save",
      },
    });
  });

  it("answers 404 for a club that does not exist", async () => {
    const db = fakeClubs();

    await expect(
      editClubPage({
        request: get("/admin/clubes/no-existe/editar"),
        id: "no-existe",
        clubs: db.repository,
        logoPaths: LOGOS,
      })
    ).resolves.toEqual({ kind: "not-found" });
    await expect(
      editClubPage({
        request: post("/admin/clubes/no-existe/editar", changes),
        id: "no-existe",
        clubs: db.repository,
        logoPaths: LOGOS,
      })
    ).resolves.toEqual({ kind: "not-found" });
    expect(db.rows.has("no-existe")).toBe(false);
  });

  it("answers 404 for a club that does not exist before validating the form", async () => {
    const db = fakeClubs();

    const result = await editClubPage({
      request: post("/admin/clubes/no-existe/editar", {
        name: "",
        logoPath: "/images/otro.png",
      }),
      id: "no-existe",
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({ kind: "not-found" });
    expect(db.writes).toEqual([]);
  });

  it("fills the form with the stored club on GET", async () => {
    const db = fakeClubs();

    const result = await editClubPage({
      request: get("/admin/clubes/regatas/editar"),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
    });

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: { values: REGATAS, errors: [] },
    });
  });

  it("offers a retry when the club cannot be loaded", async () => {
    const db = fakeClubs();
    db.state.fails = true;

    const result = await editClubPage({
      request: get("/admin/clubes/regatas/editar"),
      id: "regatas",
      clubs: db.repository,
      logoPaths: LOGOS,
      log,
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("clubListPage", () => {
  it("lists the clubs and confirms a save only for a club that exists", async () => {
    const db = fakeClubs();

    await expect(
      clubListPage({
        url: new URL(`${ORIGIN}/admin/clubes?guardado=regatas&creado=falso`),
        clubs: db.repository,
      })
    ).resolves.toEqual({
      kind: "render",
      status: 200,
      view: { clubs: [REGATAS], savedId: "regatas", createdId: undefined },
    });
  });

  it("offers a retry when the list cannot be loaded", async () => {
    const db = fakeClubs();
    db.state.fails = true;

    await expect(
      clubListPage({
        url: new URL(`${ORIGIN}/admin/clubes`),
        clubs: db.repository,
        log,
      })
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("GET never writes", () => {
  // Even a GET carrying every field (as a query string) must not save.
  const query = new URLSearchParams({
    id: "nuevo-club",
    name: "Nuevo",
    logoPath: LOGOS[0],
  });

  it.each(["GET", "HEAD", "OPTIONS"])(
    "%s on the new-club and edit pages only reads",
    async method => {
      const db = fakeClubs();
      const request = (path: string) =>
        new Request(`${ORIGIN}${path}?${query}`, { method });

      await newClubPage({
        request: request("/admin/clubes/nuevo"),
        clubs: db.repository,
        logoPaths: LOGOS,
      });
      await editClubPage({
        request: request("/admin/clubes/regatas/editar"),
        id: "regatas",
        clubs: db.repository,
        logoPaths: LOGOS,
      });
      await clubListPage({
        url: new URL(`${ORIGIN}/admin/clubes?${query}`),
        clubs: db.repository,
      });

      expect(db.writes).toEqual([]);
      expect([...db.rows.values()]).toEqual([REGATAS]);
    }
  );
});
