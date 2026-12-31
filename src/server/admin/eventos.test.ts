import { describe, expect, it } from "vitest";

import { CATEGORY_MESSAGES } from "../../domain/evento-categories";
import { UNLISTED_LABEL } from "../../domain/evento-listing";
import { EVENTO_SLUG_MESSAGES } from "../../domain/tournament-validation";
import type { Club } from "../../data/repositories/types";
import {
  categoryRecord,
  eventoRecord,
  fakeEventos,
} from "../../tests/fake-eventos";
import { PERMISSION_REASONS } from "../access/permissions";
import { RESULTS_CONFIRM_FIELDS } from "./scoring-change";
import {
  CATEGORY_REASONS,
  CATEGORY_RESULTS_WARNING,
  editEventoDetailsPage,
  eventoCategoryPage,
  eventoCategoryScoringPage,
  eventoListingPage,
  eventoListPage,
  FINISHED_LISTING_NOTE,
  eventoPage,
  LISTED_FIELD,
  moveEventoCategoryPage,
  NO_CATEGORIES,
  NO_EVENTOS_ASSIGNED,
  NO_EVENTOS_YET,
  newEventoCategoryPage,
  newEventoPage,
  removeEventoCategoryPage,
  renameEventoCategoryPage,
  UNLISTED_HINT,
  type EventoPageOptions,
} from "./eventos";
import type { Panel } from "./tournaments";

// The eventos admin handlers (issue 36), over the in-memory store.

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "op@example.com", role: "user" },
};

const CLUBS: Club[] = [
  { id: "gye", name: "GYE", logoPath: "/g.png" },
  { id: "regatas", name: "Regatas", logoPath: "/r.png" },
];

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);

const oneSet = (target: string) => ({
  bestOf: "1",
  target1: target,
  target2: "",
  target3: "",
  target4: "",
  target5: "",
});

function setup(initial: Parameters<typeof fakeEventos>[0] = []) {
  const db = fakeEventos(initial);
  const logs: string[] = [];
  const options = (
    overrides: Partial<EventoPageOptions> & { request: Request }
  ): EventoPageOptions => ({
    panel: admin,
    eventos: db.repository,
    clubs: { list: async () => CLUBS },
    log: message => logs.push(message),
    ...overrides,
  });
  return { db, options, logs };
}

/** The evento screen of `slug`, as the admin sees it. */
async function screenOf(
  options: ReturnType<typeof setup>["options"],
  slug: string
) {
  const result = await eventoPage(
    options({ request: get(`/admin/eventos/${slug}`), slug })
  );
  if (result.kind !== "render" || "failure" in result.view) {
    throw new Error("expected the evento screen");
  }
  return result.view;
}

/** A category screen, as the admin sees it. */
async function categoryScreenOf(
  options: ReturnType<typeof setup>["options"],
  slug: string,
  id: number
) {
  const result = await eventoCategoryPage(
    options({
      request: get(`/admin/eventos/${slug}/categorias/${id}`),
      slug,
      categoryId: String(id),
    })
  );
  if (result.kind !== "render" || "failure" in result.view) {
    throw new Error("expected the category screen");
  }
  return result.view;
}

describe("eventoListPage", () => {
  it("lists the eventos in progress and the drafts first, with their status in words", async () => {
    const { options } = setup([
      eventoRecord("viejo", { status: "finished" }),
      eventoRecord("borrador"),
      eventoRecord("en-juego", { status: "in_progress" }),
    ]);

    const result = await eventoListPage(
      options({ request: get("/admin/eventos") })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        canCreate: true,
        eventos: [
          { slug: "en-juego", statusLabel: "En curso" },
          { slug: "borrador", statusLabel: "Borrador" },
          { slug: "viejo", statusLabel: "Terminado" },
        ],
      },
    });
  });

  it("marks the unlisted eventos 'No aparece en la lista', and only those", async () => {
    const { options } = setup([
      eventoRecord("nucleo-gye", { status: "finished" }),
      eventoRecord("cuadrangular", { status: "in_progress", listed: false }),
    ]);

    const result = await eventoListPage(
      options({ request: get("/admin/eventos") })
    );

    const eventos =
      result.kind === "render" && "eventos" in result.view
        ? result.view.eventos
        : [];
    expect(eventos.map(e => [e.slug, e.unlistedLabel])).toEqual([
      ["cuadrangular", UNLISTED_LABEL],
      ["nucleo-gye", undefined],
    ]);
    expect(UNLISTED_LABEL).toBe("No aparece en la lista");
  });

  it("says it could not load, with a 503, when the store fails", async () => {
    const { db, options } = setup();
    db.state.fails = true;

    await expect(
      eventoListPage(options({ request: get("/admin/eventos") }))
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("newEventoPage", () => {
  it("creates a draft with the typed address and goes to its screen", async () => {
    const { db, options } = setup();

    const result = await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "Núcleo GYE",
          slug: "Núcleo GYE 2027",
          clubId: "gye",
        }),
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo-gye-2027?creado=1",
    });
    expect(db.rows.get("nucleo-gye-2027")).toMatchObject({
      name: "Núcleo GYE",
      clubId: "gye",
      status: "draft",
    });
  });

  it("the box's hint says an unticked evento is seen only by its link", () => {
    expect(UNLISTED_HINT).toBe(
      "Si no lo marcás, el evento se ve solo con su link."
    );
  });

  it("creating without ticking the box stores the evento unlisted", async () => {
    const { db, options } = setup();

    await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "Cuadrangular",
          slug: "",
          clubId: "gye",
        }),
      })
    );

    expect(db.rows.get("cuadrangular")).toMatchObject({ listed: false });
  });

  it("creating with the box ticked stores the evento listed", async () => {
    const { db, options } = setup();

    await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "Núcleo GYE 2027",
          slug: "",
          clubId: "gye",
          [LISTED_FIELD.name]: LISTED_FIELD.value,
        }),
      })
    );

    expect(db.rows.get("nucleo-gye-2027")).toMatchObject({ listed: true });
  });

  it("keeps the box as it was when the form comes back with an error", async () => {
    const { options } = setup();

    const result = await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "",
          slug: "",
          clubId: "gye",
          [LISTED_FIELD.name]: LISTED_FIELD.value,
        }),
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: { values: { listed: true } },
    });
  });

  it("refuses an address another evento has, with a message, writing nothing", async () => {
    const { db, options } = setup([eventoRecord("nucleo-gye-2027")]);

    const result = await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "Otro",
          slug: "nucleo-gye-2027",
          clubId: "gye",
        }),
      })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "slug", message: EVENTO_SLUG_MESSAGES.slugTaken }],
        values: { name: "Otro", slug: "nucleo-gye-2027", clubId: "gye" },
      },
    });
    expect(db.calls).not.toContain("create");
  });

  it("refuses the address of a fixed admin page", async () => {
    const { options } = setup();

    const result = await newEventoPage(
      options({
        request: post("/admin/eventos/nuevo", {
          name: "Nuevo",
          slug: "",
          clubId: "gye",
        }),
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        errors: [{ field: "slug", message: EVENTO_SLUG_MESSAGES.slugReserved }],
      },
    });
  });

  it("shows the empty form with the clubs on GET", async () => {
    const { db, options } = setup();

    const result = await newEventoPage(
      options({ request: get("/admin/eventos/nuevo") })
    );

    expect(result).toMatchObject({
      status: 200,
      view: {
        values: { name: "", slug: "", clubId: "", listed: false },
        clubs: [
          { value: "gye", label: "GYE" },
          { value: "regatas", label: "Regatas" },
        ],
      },
    });
    expect(db.calls).toEqual([]);
  });
});

describe("an evento with three categories (acceptance)", () => {
  it("is created, gets three categories each with its own scoring, and shows them in order", async () => {
    const { options } = setup([eventoRecord("nucleo")]);
    const add = (name: string, scoring: Record<string, string>) =>
      newEventoCategoryPage(
        options({
          request: post("/admin/eventos/nucleo/categorias/nueva", {
            name,
            ...scoring,
          }),
          slug: "nucleo",
        })
      );

    await expect(add("Núcleo A", oneSet("21"))).resolves.toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo?categoria-agregada=1",
    });
    await add("Núcleo B", oneSet("15"));
    await add("Mujeres", {
      bestOf: "3",
      target1: "12",
      target2: "12",
      target3: "7",
      target4: "",
      target5: "",
    });

    const screen = await screenOf(options, "nucleo");
    expect(
      screen.categories.map(({ name, detail }) => ({ name, detail }))
    ).toEqual([
      { name: "Núcleo A", detail: "al mejor de 1 a 21 · Sin parejas" },
      { name: "Núcleo B", detail: "al mejor de 1 a 15 · Sin parejas" },
      { name: "Mujeres", detail: "al mejor de 3 a 12 · 12 · 7 · Sin parejas" },
    ]);
    expect(screen.addCategory.state).toBe("enabled");
  });

  it("refuses a category name the evento already has, ignoring case and accents", async () => {
    const { db, options } = setup([
      eventoRecord("nucleo", {
        categories: [categoryRecord(1, { name: "Núcleo A" })],
      }),
    ]);

    const result = await newEventoCategoryPage(
      options({
        request: post("/admin/eventos/nucleo/categorias/nueva", {
          name: "nucleo a",
          ...oneSet("21"),
        }),
        slug: "nucleo",
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        errors: [{ field: "name", message: CATEGORY_MESSAGES.nameTaken }],
      },
    });
    expect(db.calls).not.toContain("addCategory");
  });

  it("offers one set to 21 on a new category's form", async () => {
    const { options } = setup([eventoRecord("nucleo")]);

    const result = await newEventoCategoryPage(
      options({
        request: get("/admin/eventos/nucleo/categorias/nueva"),
        slug: "nucleo",
      })
    );

    expect(result).toMatchObject({
      status: 200,
      view: {
        values: { name: "", bestOf: "1", targets: ["21", "", "", "", ""] },
      },
    });
  });
});

describe("eventoPage", () => {
  it("shows Nombre and Club with Editar, and the fixed address", async () => {
    const { options } = setup([eventoRecord("nucleo")]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.rows.map(row => [row.label, row.value, row.edit])).toEqual([
      [
        "Nombre",
        "Evento nucleo",
        { kind: "link", href: "/admin/eventos/nucleo/editar" },
      ],
      ["Club", "GYE", { kind: "link", href: "/admin/eventos/nucleo/editar" }],
      ["Dirección", "/eventos/nucleo/", { kind: "none" }],
      [
        "Lista de eventos",
        "Aparece en la lista",
        { kind: "link", href: "/admin/eventos/nucleo/lista" },
      ],
    ]);
    expect(screen.screen).toMatchObject({
      draft: true,
      statusLabel: "Borrador",
    });
  });

  it("shows an evento without categories: its data, the empty Categorías card and a way to add one", async () => {
    const { options } = setup([eventoRecord("vacio")]);

    const screen = await screenOf(options, "vacio");

    expect(screen.rows.map(row => row.label)).toEqual([
      "Nombre",
      "Club",
      "Dirección",
      "Lista de eventos",
    ]);
    expect(screen.categories).toEqual([]);
    expect(screen.categoriesEmpty).toBe(NO_CATEGORIES);
    expect(screen.addCategory).toEqual({
      state: "enabled",
      href: "/admin/eventos/vacio/categorias/nueva",
    });
  });

  it("says nothing about an empty card once the evento has a category", async () => {
    const { options } = setup([
      eventoRecord("nucleo", { categories: [categoryRecord(1)] }),
    ]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.categories).toHaveLength(1);
    expect(screen.categoriesEmpty).toBeUndefined();
  });

  it("says why no category can be added once the evento started", async () => {
    const { options } = setup([
      eventoRecord("nucleo", { status: "in_progress" }),
    ]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.addCategory).toMatchObject({ state: "disabled" });
    expect(
      screen.addCategory.state === "disabled" && screen.addCategory.reason
    ).toBe(
      "Las categorías se cambian solo mientras el evento está en borrador."
    );
  });

  it("shows the admin a finished evento with its note at the top, and its data locked (issue 39)", async () => {
    const { options } = setup([eventoRecord("nucleo", { status: "finished" })]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.screen.lockNotice).toBeUndefined();
    expect(screen.screen.finishedNote).toBe(
      `${PERMISSION_REASONS.finishedCorrections} ${FINISHED_LISTING_NOTE}`
    );
    // Said once, under the categories (the name and club rows lose their
    // Editar): never a second note under Datos.
    expect(screen).not.toHaveProperty("settingsLock");
    expect(screen.addCategory).toMatchObject({
      reason:
        "Este evento terminó: el nombre, el club, la puntuación y los operadores ya no se cambian.",
    });
    // Every row but the listing (issue 44, owner 2026-12-22).
    expect(screen.rows.map(row => [row.label, row.edit.kind])).toEqual([
      ["Nombre", "none"],
      ["Club", "none"],
      ["Dirección", "none"],
      ["Lista de eventos", "link"],
    ]);
    expect(screen.forward).toBeUndefined();
    expect(screen.backward).toBeUndefined();
    expect(screen.liveStatus).toBeUndefined();
  });

  it("answers 404 for an unknown slug", async () => {
    const { options } = setup();

    await expect(
      eventoPage(options({ request: get("/admin/eventos/x"), slug: "x" }))
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("editEventoDetailsPage", () => {
  it("saves the name and club and goes back with its notice", async () => {
    const { db, options } = setup([eventoRecord("nucleo")]);

    const result = await editEventoDetailsPage(
      options({
        request: post("/admin/eventos/nucleo/editar", {
          name: "Núcleo 2027",
          clubId: "regatas",
        }),
        slug: "nucleo",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo?guardado=1",
    });
    expect(db.rows.get("nucleo")).toMatchObject({
      name: "Núcleo 2027",
      clubId: "regatas",
    });
  });

  it("shows the box as stored, and editing toggles the listing", async () => {
    const { db, options } = setup([eventoRecord("nucleo", { listed: false })]);
    const form = await editEventoDetailsPage(
      options({ request: get("/admin/eventos/nucleo/editar"), slug: "nucleo" })
    );
    expect(form).toMatchObject({
      status: 200,
      view: { values: { listed: false } },
    });

    const save = (fields: Record<string, string>) =>
      editEventoDetailsPage(
        options({
          request: post("/admin/eventos/nucleo/editar", {
            name: "Núcleo",
            clubId: "gye",
            ...fields,
          }),
          slug: "nucleo",
        })
      );

    await save({ [LISTED_FIELD.name]: LISTED_FIELD.value });
    expect(db.rows.get("nucleo")).toMatchObject({ listed: true });
    await save({});
    expect(db.rows.get("nucleo")).toMatchObject({ listed: false });
  });

  it.each([
    ["ticked", { [LISTED_FIELD.name]: LISTED_FIELD.value }, true],
    ["unticked", {}, false],
  ] as const)(
    "keeps the box %s when an empty name sends the form back",
    async (_, box, listed) => {
      const { db, options } = setup([
        eventoRecord("nucleo", { listed: !listed }),
      ]);

      const result = await editEventoDetailsPage(
        options({
          request: post("/admin/eventos/nucleo/editar", {
            name: "",
            clubId: "gye",
            ...box,
          }),
          slug: "nucleo",
        })
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 422,
        view: { values: { listed } },
      });
      expect(db.calls).not.toContain("updateDetails");
    }
  );

  it("an unlisted evento's screen says so in its Lista de eventos row", async () => {
    const { options } = setup([eventoRecord("nucleo", { listed: false })]);

    const screen = await screenOf(options, "nucleo");

    expect(
      screen.rows.find(row => row.label === "Lista de eventos")
    ).toMatchObject({
      value: "No aparece en la lista",
      detail: "Se ve solo con su link.",
    });
  });

  it("refuses a finished evento with 409 and the reason in the evento's words", async () => {
    const { db, options } = setup([
      eventoRecord("nucleo", { status: "finished" }),
    ]);

    const result = await editEventoDetailsPage(
      options({
        request: post("/admin/eventos/nucleo/editar", {
          name: "X",
          clubId: "gye",
        }),
        slug: "nucleo",
      })
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    const view = result.kind === "render" ? result.view : undefined;
    expect(view && "refused" in view && view.refused).toMatch(
      /^Este evento terminó/
    );
    expect(db.calls).not.toContain("updateDetails");
  });
});

describe("eventoListingPage (issue 44)", () => {
  const save = (
    options: ReturnType<typeof setup>["options"],
    fields: Record<string, string>
  ) =>
    eventoListingPage(
      options({
        request: post("/admin/eventos/nucleo/lista", fields),
        slug: "nucleo",
      })
    );

  it.each(["draft", "in_progress", "finished"] as const)(
    "lets the admin toggle the listing of a %s evento, and stores it",
    async status => {
      const { db, options } = setup([eventoRecord("nucleo", { status })]);

      expect(await save(options, {})).toEqual({
        kind: "redirect",
        location: "/admin/eventos/nucleo?lista-guardada=1",
      });
      expect(db.rows.get("nucleo")).toMatchObject({ listed: false, status });
      await save(options, { [LISTED_FIELD.name]: LISTED_FIELD.value });
      expect(db.rows.get("nucleo")).toMatchObject({ listed: true });
    }
  );

  it("reads only the ticked value as listed", async () => {
    const { db, options } = setup([eventoRecord("nucleo")]);

    await save(options, { [LISTED_FIELD.name]: "true" });

    expect(db.rows.get("nucleo")).toMatchObject({ listed: false });
  });

  it("shows the box as stored on GET, a finished evento included", async () => {
    const { options } = setup([
      eventoRecord("nucleo", { status: "finished", listed: false }),
    ]);

    const result = await eventoListingPage(
      options({ request: get("/admin/eventos/nucleo/lista"), slug: "nucleo" })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: { listed: false },
    });
  });

  it("keeps the name and club refused on a finished evento", async () => {
    const { db, options } = setup([
      eventoRecord("nucleo", { status: "finished" }),
    ]);

    const result = await editEventoDetailsPage(
      options({
        request: post("/admin/eventos/nucleo/editar", {
          name: "Otro",
          clubId: "gye",
          [LISTED_FIELD.name]: LISTED_FIELD.value,
        }),
        slug: "nucleo",
      })
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(db.calls).not.toContain("updateDetails");
  });

  it("says it could not save, with a 503, keeping the box", async () => {
    const { db, options } = setup([eventoRecord("nucleo", { listed: false })]);
    // The evento is read; the write is lost.
    const { updateListing } = db.repository;
    db.repository.updateListing = async evento => {
      db.state.fails = true;
      return updateListing(evento);
    };

    await expect(
      save(options, { [LISTED_FIELD.name]: LISTED_FIELD.value })
    ).resolves.toMatchObject({
      kind: "render",
      status: 503,
      view: { listed: true, failure: "save" },
    });
  });
});

describe("a category's scoring", () => {
  const withResults = () =>
    setup([
      eventoRecord("nucleo", {
        hasResults: true,
        categories: [
          categoryRecord(1, {
            name: "Núcleo A",
            pairs: 4,
            matches: 3,
            results: 2,
          }),
          categoryRecord(2, {
            name: "Núcleo B",
            pairs: 2,
            matches: 1,
            results: 1,
          }),
        ],
      }),
    ]);
  const scoringPost = (fields: Record<string, string>) =>
    post("/admin/eventos/nucleo/categorias/1/puntuacion", fields);

  it.each(["in_progress", "finished"] as const)(
    "is locked in %s: the row's Editar is disabled with the reason, and a save is refused",
    async status => {
      const { db, options } = setup([
        eventoRecord("nucleo", { status, categories: [categoryRecord(1)] }),
      ]);

      const screen = await categoryScreenOf(options, "nucleo", 1);
      const row = screen.rows.find(r => r.label === "Puntuación");
      expect(row?.edit.kind).toBe("disabled");
      expect(row?.edit.kind === "disabled" && row.edit.reason).toMatch(
        /evento/
      );

      const result = await eventoCategoryScoringPage(
        options({
          request: scoringPost(oneSet("15")),
          slug: "nucleo",
          categoryId: "1",
        })
      );
      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(db.calls).not.toContain("updateCategoryScoring");
    }
  );

  it("saves a draft's category scoring without results directly", async () => {
    const { db, options } = setup([
      eventoRecord("nucleo", { categories: [categoryRecord(1)] }),
    ]);

    const result = await eventoCategoryScoringPage(
      options({
        request: scoringPost(oneSet("15")),
        slug: "nucleo",
        categoryId: "1",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo/categorias/1?puntuacion=1",
    });
    expect(db.rows.get("nucleo")?.categories[0]?.scoring).toEqual({
      bestOf: 1,
      targets: [15],
    });
  });

  it("warns how many of the category's results a save deletes", async () => {
    const { options } = withResults();

    const result = await eventoCategoryScoringPage(
      options({
        request: get("/admin/eventos/nucleo/categorias/1/puntuacion"),
        slug: "nucleo",
        categoryId: "1",
      })
    );

    expect(result).toMatchObject({
      status: 200,
      view: { results: { count: 2 } },
    });
    expect(CATEGORY_RESULTS_WARNING.title(2)).toContain("de esta categoría");
  });

  it("needs the confirmation to change it with results, writing nothing without it", async () => {
    const { db, options } = withResults();

    const result = await eventoCategoryScoringPage(
      options({
        request: scoringPost(oneSet("15")),
        slug: "nucleo",
        categoryId: "1",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { results: { count: 2, problem: "missing" } },
    });
    expect(db.calls).not.toContain("updateCategoryScoring");
  });

  it("with the confirmation, deletes only that category's results", async () => {
    const { db, options, logs } = withResults();

    const result = await eventoCategoryScoringPage(
      options({
        request: scoringPost({
          ...oneSet("15"),
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "nucleo",
        categoryId: "1",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo/categorias/1?resultados-borrados=1",
    });
    const categories = db.rows.get("nucleo")?.categories;
    expect(categories?.[0]).toMatchObject({
      results: 0,
      scoring: { targets: [15] },
    });
    expect(categories?.[1]).toMatchObject({
      results: 1,
      scoring: { targets: [21] },
    });
    expect(logs).toContain(
      "Eventos admin: scoring-cleared slug=nucleo category=1 deleted=2 user=u1"
    );
  });

  it("asks again when the count changed since the form", async () => {
    const { db, options } = withResults();

    const result = await eventoCategoryScoringPage(
      options({
        request: scoringPost({
          ...oneSet("15"),
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "1",
        }),
        slug: "nucleo",
        categoryId: "1",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { results: { count: 2, problem: "changed" } },
    });
    expect(db.calls).not.toContain("updateCategoryScoring");
  });

  it("answers 404 for a category of no evento's", async () => {
    const { options } = withResults();

    await expect(
      eventoCategoryScoringPage(
        options({
          request: scoringPost(oneSet("15")),
          slug: "nucleo",
          categoryId: "99",
        })
      )
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("renaming, moving and removing categories", () => {
  const three = () =>
    setup([
      eventoRecord("nucleo", {
        categories: [
          categoryRecord(1, { name: "A" }),
          categoryRecord(2, { name: "B", pairs: 2 }),
          categoryRecord(3, { name: "C" }),
        ],
      }),
    ]);

  it("renames a category, refusing another's name", async () => {
    const { db, options } = three();
    const rename = (name: string) =>
      renameEventoCategoryPage(
        options({
          request: post("/admin/eventos/nucleo/categorias/1/nombre", { name }),
          slug: "nucleo",
          categoryId: "1",
        })
      );

    await expect(rename("b")).resolves.toMatchObject({
      status: 422,
      view: { errors: [{ message: CATEGORY_MESSAGES.nameTaken }] },
    });
    await expect(rename("Mujeres")).resolves.toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo/categorias/1?nombre=1",
    });
    expect(db.rows.get("nucleo")?.categories[0]?.name).toBe("Mujeres");
  });

  it("moves a category down and up, and offers only the moves it has", async () => {
    const { options } = three();
    const move = (id: number, direccion: string) =>
      moveEventoCategoryPage(
        options({
          request: post(`/admin/eventos/nucleo/categorias/${id}/mover`, {
            direccion,
          }),
          slug: "nucleo",
          categoryId: String(id),
        })
      );

    expect(
      (await categoryScreenOf(options, "nucleo", 1)).moves.map(m => m.direction)
    ).toEqual(["down"]);
    await expect(move(1, "bajar")).resolves.toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo/categorias/1?movida=1",
    });
    expect(
      (await screenOf(options, "nucleo")).categories.map(c => c.name)
    ).toEqual(["B", "A", "C"]);
    await move(3, "subir");
    expect(
      (await screenOf(options, "nucleo")).categories.map(c => c.name)
    ).toEqual(["B", "C", "A"]);
    expect((await categoryScreenOf(options, "nucleo", 1)).position).toBe(
      "3 de 3"
    );
  });

  it("removes only an empty category, and says why not for one with pairs", async () => {
    const { db, options } = three();
    const remove = (
      id: number,
      request = post(`/admin/eventos/nucleo/categorias/${id}/quitar`, {})
    ) =>
      removeEventoCategoryPage(
        options({ request, slug: "nucleo", categoryId: String(id) })
      );

    const withPairs = await categoryScreenOf(options, "nucleo", 2);
    expect(withPairs.remove).toMatchObject({
      state: "disabled",
      reason: CATEGORY_REASONS.hasFixture,
    });
    await expect(remove(2)).resolves.toMatchObject({ status: 409 });
    expect(db.calls).not.toContain("removeCategory");

    await expect(
      remove(3, get("/admin/eventos/nucleo/categorias/3/quitar"))
    ).resolves.toMatchObject({
      status: 200,
      view: { category: { name: "C" } },
    });
    await expect(remove(3)).resolves.toEqual({
      kind: "redirect",
      location: "/admin/eventos/nucleo?categoria-quitada=1",
    });
    expect(db.rows.get("nucleo")?.categories.map(c => c.name)).toEqual([
      "A",
      "B",
    ]);
  });
});

describe.each(["in_progress", "finished"] as const)(
  "an evento %s: its categories stay as they are",
  status => {
    const started = () =>
      setup([
        eventoRecord("nucleo", {
          status,
          categories: [
            categoryRecord(1, { name: "A" }),
            categoryRecord(2, { name: "B" }),
          ],
        }),
      ]);
    const WRITES = ["renameCategory", "reorderCategories", "removeCategory"];

    it.each([
      [
        "renames",
        renameEventoCategoryPage,
        "/admin/eventos/nucleo/categorias/1/nombre",
        { name: "Mujeres" },
      ],
      [
        "moves",
        moveEventoCategoryPage,
        "/admin/eventos/nucleo/categorias/1/mover",
        { direccion: "bajar" },
      ],
      [
        "removes",
        removeEventoCategoryPage,
        "/admin/eventos/nucleo/categorias/1/quitar",
        {},
      ],
    ] as const)(
      "refuses when it %s one, writing nothing",
      async (_, page, path, fields) => {
        const { db, options } = started();
        const before = structuredClone(db.rows.get("nucleo"));

        const result = await page(
          options({
            request: post(path, fields),
            slug: "nucleo",
            categoryId: "1",
          })
        );

        expect(result).toMatchObject({ kind: "render", status: 409 });
        expect(db.calls.filter(call => WRITES.includes(call))).toEqual([]);
        expect(db.rows.get("nucleo")).toEqual(before);
      }
    );
  }
);

describe("an operator (issue 38 opens eventos to them)", () => {
  /** The admin's own handlers: never an operator's, whatever the evento. */
  const ADMIN_HANDLERS = [
    newEventoPage,
    editEventoDetailsPage,
    newEventoCategoryPage,
    eventoCategoryPage,
    renameEventoCategoryPage,
    eventoCategoryScoringPage,
    moveEventoCategoryPage,
    removeEventoCategoryPage,
  ];

  it.each(
    ADMIN_HANDLERS.flatMap(
      handler =>
        [
          [handler.name, "GET", handler],
          [handler.name, "POST", handler],
        ] as const
    )
  )(
    "%s on %s is forbidden before any read, even when assigned",
    async (_, method, handler) => {
      const { db, options } = setup([
        eventoRecord("nucleo", {
          operatorIds: ["u2"],
          categories: [categoryRecord(1)],
        }),
      ]);
      const request =
        method === "GET"
          ? get("/admin/eventos/nucleo")
          : post("/admin/eventos/nucleo", { name: "x", ...oneSet("21") });

      await expect(
        handler(
          options({ panel: operator, request, slug: "nucleo", categoryId: "1" })
        )
      ).resolves.toEqual({ kind: "forbidden" });
      expect(db.calls).toEqual([]);
    }
  );

  it("lists only the eventos assigned to them in draft or in progress, by their own id", async () => {
    const { db, options } = setup([
      eventoRecord("viejo", { status: "finished", operatorIds: ["u2"] }),
      eventoRecord("ajeno", { operatorIds: ["u9"] }),
      eventoRecord("borrador", { operatorIds: ["u2"] }),
      eventoRecord("en-juego", { status: "in_progress", operatorIds: ["u2"] }),
    ]);

    const result = await eventoListPage(
      options({ panel: operator, request: get("/admin/eventos") })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        canCreate: false,
        eventos: [{ slug: "en-juego" }, { slug: "borrador" }],
      },
    });
    expect(db.calls).toEqual(["listAssignedTo"]);
  });

  it("never shows them the 'No aparece en la lista' mark: the listing is the admin's", async () => {
    const { options } = setup([
      eventoRecord("cuadrangular", { operatorIds: ["u2"], listed: false }),
    ]);

    const result = await eventoListPage(
      options({ panel: operator, request: get("/admin/eventos") })
    );

    const eventos =
      result.kind === "render" && "eventos" in result.view
        ? result.view.eventos
        : [];
    expect(eventos.map(e => e.slug)).toEqual(["cuadrangular"]);
    expect(eventos[0]).not.toHaveProperty("unlistedLabel");
  });

  it("is refused the listing page of an evento assigned to them, before any read", async () => {
    const { db, options } = setup([
      eventoRecord("cuadrangular", { operatorIds: ["u2"], listed: false }),
    ]);

    const result = await eventoListingPage(
      options({
        panel: operator,
        request: post("/admin/eventos/cuadrangular/lista", {
          [LISTED_FIELD.name]: LISTED_FIELD.value,
        }),
        slug: "cuadrangular",
      })
    );

    expect(result).toEqual({ kind: "forbidden" });
    expect(db.calls).toEqual([]);
    expect(db.rows.get("cuadrangular")).toMatchObject({ listed: false });
  });

  it("says they have no eventos yet when none is assigned", async () => {
    const { options } = setup([eventoRecord("ajeno", { operatorIds: ["u9"] })]);

    const result = await eventoListPage(
      options({ panel: operator, request: get("/admin/eventos") })
    );

    expect(result).toMatchObject({
      view: { eventos: [], empty: NO_EVENTOS_ASSIGNED },
    });
  });

  it("keeps the admin's empty list text", async () => {
    const { options } = setup();

    const result = await eventoListPage(
      options({ request: get("/admin/eventos") })
    );

    expect(result).toMatchObject({ view: { empty: NO_EVENTOS_YET } });
  });

  it.each(["draft", "in_progress"] as const)(
    "shows an assigned evento in %s with its pairs and matches only",
    async status => {
      const { options } = setup([
        eventoRecord("nucleo", {
          status,
          operatorIds: ["u2"],
          categories: [categoryRecord(1, { pairs: 2 })],
        }),
      ]);

      const result = await eventoPage(
        options({
          panel: operator,
          request: get("/admin/eventos/nucleo"),
          slug: "nucleo",
        })
      );
      if (result.kind !== "render" || "failure" in result.view) {
        throw new Error("expected the evento screen");
      }

      expect(result.view.settings).toBe(false);
      expect(result.view.rows).toEqual([]);
      expect(result.view.categories).toEqual([]);
      expect(result.view.categoriesEmpty).toBeUndefined();
      expect(result.view.addCategory.state).toBe("hidden");
      expect(result.view.operators).toBeUndefined();
      expect(result.view.pairs).toEqual([
        expect.objectContaining({
          name: "Categoría 1",
          href: "/admin/eventos/nucleo/1",
        }),
      ]);
      expect(result.view.matches.href).toBe("/admin/eventos/nucleo/partidos");
    }
  );

  it("gives an operator a view with no operator ids, club id or admin section", async () => {
    const { options } = setup([
      eventoRecord("nucleo", {
        operatorIds: ["u2", "otro-operador"],
        categories: [categoryRecord(1, { pairs: 2 })],
      }),
    ]);

    const result = await eventoPage(
      options({
        panel: operator,
        request: get("/admin/eventos/nucleo"),
        slug: "nucleo",
      })
    );
    if (result.kind !== "render" || "failure" in result.view) {
      throw new Error("expected the evento screen");
    }
    const json = JSON.stringify(result.view);

    expect(Object.keys(result.view).sort()).toEqual(
      [
        "addCategory",
        "categories",
        "matches",
        "notice",
        "pairs",
        "rows",
        "screen",
        "settings",
      ].sort()
    );
    expect(json).not.toContain("otro-operador");
    expect(json).not.toContain('"u2"');
    expect(json).not.toContain("operatorIds");
    expect(json).not.toContain("clubId");
    expect(json).not.toContain("/operadores");
  });

  it.each([
    ["not assigned to them", { operatorIds: ["u9"] }],
    ["finished", { status: "finished" as const, operatorIds: ["u2"] }],
  ])("refuses the screen of an evento %s", async (_, overrides) => {
    const { db, options } = setup([eventoRecord("nucleo", overrides)]);

    const result = await eventoPage(
      options({
        panel: operator,
        request: get("/admin/eventos/nucleo"),
        slug: "nucleo",
      })
    );

    expect(result).toEqual({ kind: "forbidden" });
    expect(db.calls).toEqual(["get"]);
  });

  it("gets the same 403 for an unknown slug, which the admin gets as a 404", async () => {
    const { options } = setup();
    const request = get("/admin/eventos/no-existe");

    await expect(
      eventoPage(options({ panel: operator, request, slug: "no-existe" }))
    ).resolves.toEqual({ kind: "forbidden" });
    await expect(
      eventoPage(options({ request, slug: "no-existe" }))
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("the evento screen's Operadores row (issue 38)", () => {
  it("shows the admin the count, linking to the evento's operators screen", async () => {
    const { options } = setup([
      eventoRecord("nucleo", { operatorIds: ["u2", "u3"] }),
    ]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.settings).toBe(true);
    expect(screen.operators).toEqual({
      countLabel: "2 asignados",
      href: "/admin/eventos/nucleo/operadores",
    });
  });

  it("keeps the count without a link once the evento finished", async () => {
    const { options } = setup([
      eventoRecord("nucleo", { status: "finished", operatorIds: [] }),
    ]);

    const screen = await screenOf(options, "nucleo");

    expect(screen.operators).toEqual({ countLabel: "Ninguno asignado" });
  });
});
