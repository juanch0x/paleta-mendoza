// @vitest-environment jsdom
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";

import AdminLayout from "../components/admin/AdminLayout.astro";
import LifecycleStep from "../components/admin/tournaments/LifecycleStep.astro";
import ErrorPage from "../pages/500.astro";
import NotFoundPage from "../pages/admin/[...path].astro";
import MorePage from "../pages/admin/mas.astro";

// The panel's shell as the browser gets it: the real layout and pages,
// rendered for each role as src/middleware.ts leaves `locals`, and with no
// user, as on /ingresar and /crear-contrasena.

type Panel = NonNullable<App.Locals["panel"]>;
type Component = Parameters<AstroContainer["renderToResponse"]>[0];

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Ana Díaz", email: "op@example.com", role: "user" },
};

const pages = import.meta.glob<string>(
  "../pages/admin/*/[[]slug]/index.astro",
  { query: "?raw", import: "default", eager: true }
);

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({
    astroConfig: { site: "https://paleta.example.com" },
  });
});

async function open(
  path: string,
  panel: Panel | undefined,
  component: Component = AdminLayout
) {
  const response = await container.renderToResponse(component, {
    props: { title: "Pantalla" },
    slots: component === AdminLayout ? { default: "<p>Contenido</p>" } : {},
    locals: (panel ? { panel } : {}) as App.Locals,
    request: new Request(`https://paleta.example.com${path}`),
    partial: false,
  });
  const document = new DOMParser().parseFromString(
    await response.text(),
    "text/html"
  );
  return { status: response.status, document };
}

const text = (element: Element) =>
  element.textContent!.replace(/\s+/g, " ").trim();
const links = (root: Element | null) =>
  [...(root?.querySelectorAll("a") ?? [])].map(text);
const bar = (document: Document) => document.querySelector("[data-panel-bar]");
const sidebar = (document: Document) =>
  document.querySelector("header nav[aria-label=Panel]");

describe("the panel's shell", () => {
  it.each([
    ["admin", admin, ["Jugadores", "Clubes", "Operadores"]],
    ["operator", operator, []],
  ])("shows the %s their menu, in order", async (_, panel, others) => {
    const { document } = await open("/admin", panel);

    expect(links(sidebar(document))).toEqual([
      "Inicio",
      "Torneos",
      "Eventos",
      ...others,
    ]);
    expect(links(bar(document))).toEqual([
      "Inicio",
      "Torneos",
      "Eventos",
      "Más",
    ]);
  });

  it("marks the current section for screen readers, also on an inner screen", async () => {
    const { document } = await open("/admin/clubes/regatas/editar", admin);
    const current = [...document.querySelectorAll("[aria-current]")];

    expect(current.map(text)).toEqual(["Clubes", "Más"]);
  });

  it("replaces the public header, live dot, theme button and footer", async () => {
    const { document } = await open("/admin", admin);

    expect(document.querySelector("footer")).toBeNull();
    for (const id of ["nav-menu", "theme-btn", "active-tournament-shortcut"]) {
      expect(document.getElementById(id), id).toBeNull();
    }
    const out = [...document.querySelectorAll('a[href="/"]')];
    expect(out.map(text)).toEqual(["Ver el sitio", "Ver el sitio"]);
  });

  it("starts with a skip link to the content", async () => {
    const { document } = await open("/admin", admin);
    const first = document.body.querySelector("a, button")!;

    expect(text(first)).toBe("Ir al contenido");
    expect(first.getAttribute("href")).toBe("#main-content");
    expect(text(document.getElementById("main-content")!)).toContain(
      "Contenido"
    );
  });

  it("hides the icons from screen readers", async () => {
    const { document } = await open("/admin", admin);
    const icons = [...document.querySelectorAll("nav svg")];

    expect(icons).toHaveLength(10);
    expect(icons.every(i => i.getAttribute("aria-hidden") === "true")).toBe(
      true
    );
  });

  it("signs out with a POST form in the sidebar", async () => {
    const { document } = await open("/admin", operator);
    const form = document.querySelector("header form")!;

    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("/cerrar-sesion");
    expect(text(form)).toBe("Cerrar sesión");
  });

  it("draws under the notch only in the panel, which keeps clear of it", async () => {
    const viewport = async (panel?: Panel) =>
      (await open("/admin", panel)).document
        .querySelector("meta[name=viewport]")
        ?.getAttribute("content");

    expect(await viewport(admin)).toBe(
      "width=device-width, viewport-fit=cover"
    );
    expect(await viewport()).toBe("width=device-width");
  });
});

describe("the signed-out pages", () => {
  it.each(["/ingresar", "/crear-contrasena"])(
    "%s keeps the public header and footer, with no panel menu",
    async path => {
      const { document } = await open(path, undefined);

      expect(document.getElementById("nav-menu")).not.toBeNull();
      expect(document.getElementById("theme-btn")).not.toBeNull();
      expect(document.querySelector("footer")).not.toBeNull();
      expect(document.querySelector("nav[aria-label=Panel]")).toBeNull();
      expect(document.body.innerHTML).not.toContain("Cerrar sesión");
      expect(document.body.innerHTML).not.toContain('href="/admin');
    }
  );
});

describe("/admin/mas", () => {
  it("lists the admin's other sections, then the account", async () => {
    const { document, status } = await open("/admin/mas", admin, MorePage);
    const main = document.getElementById("main-content")!;

    expect(status).toBe(200);
    expect(
      [...main.querySelectorAll("a")].map(a => a.getAttribute("href"))
    ).toEqual(["/admin/jugadores", "/admin/clubes", "/admin/operadores"]);
    expect(text(main)).toContain("Tu cuenta Dueña Administrador Cerrar sesión");
  });

  it("shows an operator only their account and Cerrar sesión", async () => {
    const { document, status } = await open("/admin/mas", operator, MorePage);
    const main = document.getElementById("main-content")!;

    expect(status).toBe(200);
    expect(main.querySelectorAll("a")).toHaveLength(0);
    expect(text(main)).toBe("Más Tu cuenta Ana Díaz Operador Cerrar sesión");
    const form = main.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("/cerrar-sesion");
  });
});

describe("an unknown path under /admin", () => {
  it("answers 404 and keeps the menu, with nothing marked", async () => {
    const { document, status } = await open(
      "/admin/no-existe",
      admin,
      NotFoundPage
    );

    expect(status).toBe(404);
    expect(links(bar(document))).toHaveLength(4);
    expect(document.querySelector("[aria-current]")).toBeNull();
  });
});

describe("a page that fails (500)", () => {
  it("keeps the panel's menu for someone signed in to it", async () => {
    const { document } = await open("/admin/torneos", admin, ErrorPage);

    expect(links(bar(document))).toHaveLength(4);
    expect(document.querySelector("footer")).toBeNull();
  });

  it("keeps the public header and footer for anyone else", async () => {
    const { document } = await open("/jugadores/x", undefined, ErrorPage);

    expect(bar(document)).toBeNull();
    expect(document.getElementById("nav-menu")).not.toBeNull();
    expect(document.querySelector("footer")).not.toBeNull();
  });
});

describe("the step forward on a tournament's screen", () => {
  const draw = async (props: Record<string, unknown>) =>
    new DOMParser().parseFromString(
      await container.renderToString(LifecycleStep, { props }),
      "text/html"
    );
  const start = {
    transition: "start",
    label: "Empezar torneo",
    hint: "El torneo se ve en el sitio.",
    href: "/admin/torneos/t/empezar",
  };

  it("links to its confirmation page, with the consequence", async () => {
    const document = await draw({
      action: { ...start, state: { state: "enabled" } },
    });

    expect(document.querySelector("a")?.getAttribute("href")).toBe(start.href);
    expect(text(document.body)).toBe(`${start.label} ${start.hint}`);
  });

  it("stays visible when disabled, tied to its reason", async () => {
    const reason = "Falta cargar parejas";
    const document = await draw({
      action: { ...start, state: { state: "disabled", reason } },
    });
    const button = document.querySelector("button")!;

    expect(button.getAttribute("aria-disabled")).toBe("true");
    const id = button.getAttribute("aria-describedby")!;
    expect(text(document.getElementById(id)!)).toBe(reason);
    expect(document.querySelector("a")).toBeNull();
  });

  it.each([
    ["federation", "Estado del torneo"],
    ["evento", "Estado del evento"],
  ])("names its section for a tournament of kind %s", async (kind, name) => {
    const document = await draw({
      action: { ...start, state: { state: "enabled" } },
      kind,
    });

    expect(
      document
        .querySelector("[data-lifecycle-step]")
        ?.getAttribute("aria-label")
    ).toBe(name);
  });

  // The two pages read the database, so only their source is checked.
  it.each([
    ["torneos", ""],
    ["eventos", ' kind="evento"'],
  ])("is on the /admin/%s/[slug] screen", (section, kind) => {
    const page = pages[`../pages/admin/${section}/[slug]/index.astro`];

    expect(page?.replace(/\s+/g, " ")).toMatch(
      new RegExp(
        `\\{ ?result\\.view\\.forward && \\(? ?<LifecycleStep action=\\{result\\.view\\.forward\\}${kind} />`
      )
    );
  });
});
