// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { RESULT_MESSAGES } from "../../../domain/result-entry";
import { addRouterForwarder } from "../../../tests/layout-popstate";
import { FRAGMENT_HEADER } from "../../../server/admin/result-fragment";
import {
  DIALOG_LINKS,
  DIALOG_MESSAGES,
  dialogEnvironment,
  setUpResultDialog,
  TIME_LIMITS,
} from "./result-dialog";

// The dialog on a page shaped as the matches page draws it (index.astro,
// MatchRow, MatchFilterBar, ResultDialog, EmptyFilters), and the result
// screen's answers shaped as ResultPanel and ResultSaved draw them: the same
// `data-` hooks (result-dialog-hooks.test.ts checks each hook used here is
// in those sources). jsdom has no `showModal`, so the test gives `<dialog>`
// a minimal one. Every test starts from a fresh history entry for the list
// and the dialog's state reset, so the tests pass in any order.

beforeAll(() => {
  addRouterForwarder();
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal: () => void;
  };
  Object.defineProperty(proto, "open", {
    configurable: true,
    get(this: HTMLDialogElement) {
      return this.hasAttribute("open");
    },
  });
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  Element.prototype.scrollIntoView = () => {};
  if (!globalThis.CSS?.escape)
    vi.stubGlobal("CSS", { escape: (value: string) => value });
});

const mark = (id: number) =>
  `<span id="partido-${id}-falta" data-missing-result="${id}" aria-hidden="true">!</span>`;

const card = (id: number, missing: boolean, result = "") => `
  <li id="partido-${id}" data-match-row data-match-id="${id}"${result && " data-played"}>
    <a href="/admin/torneos/t/partidos/${id}/resultado?dia=2027-02-13" data-result-link>
      <span data-mark-slot>${missing ? mark(id) : ""}</span>
      Partido ${id} ${result}
    </a>
  </li>`;

const chip = (missing: boolean) => `
  <li class="flex">
    <a href="?dia=2027-02-13" data-day-chip aria-label="Sábado 13/2${missing ? ", falta cargar resultados" : ""}">
      ${missing ? '<span data-missing-dot aria-hidden="true"></span>' : ""}Sáb
    </a>
  </li>`;

const toggle = (count: number) =>
  `<a href="?falta=si" data-missing-toggle>Falta resultado (${count})</a>`;

function drawList(ids: number[] = [1, 4], marked = ids) {
  document.body.innerHTML = `
    <main>
      <div data-result-notices></div>
      <nav data-match-filters>
        <ul data-day-strip>${chip(true)}</ul>
        <div data-missing-slot>${toggle(2)}</div>
      </nav>
      <div data-match-list>
        <section><h2>Sábado</h2><ul>${ids.map(id => card(id, marked.includes(id))).join("")}</ul></section>
      </div>
      <template data-empty-list>
        <div data-empty-filters>
          <p>No hay partidos con esos filtros.</p>
          <a href="/admin/torneos/t/partidos?dia=2027-02-13">Quitar los filtros</a>
        </div>
      </template>
      <dialog data-result-dialog>
        <button type="button" data-result-close>Cerrar</button>
        <p data-result-status role="status" hidden></p>
        <div data-result-slot></div>
      </dialog>
    </main>`;
  setUpResultDialog();
  return {
    dialog: document.querySelector<HTMLDialogElement>("[data-result-dialog]")!,
    slot: document.querySelector<HTMLElement>("[data-result-slot]")!,
  };
}

/** One set's column of the scoreboard: side A's input, then side B's. */
const setLine = (set: number, a = "", b = "") => `
  <fieldset id="set-${set}" data-set-line="${set}">
    <legend>Set ${set}</legend>
    <input name="set${set}a" value="${a}" data-games>
    <input name="set${set}b" value="${b}" data-games>
  </fieldset>`;

/** The result screen as the page draws it, around ResultPanel's markup. */
const resultPage = (
  options: {
    id?: number;
    conflict?: string;
    values?: [string, string][];
  } = {}
) => {
  const id = options.id ?? 1;
  const values = options.values ?? [
    ["", ""],
    ["", ""],
    ["", ""],
  ];
  return `<!DOCTYPE html><html><body><main><h1>Resultado</h1>
    <div data-result-panel data-match-id="${id}">
      ${options.conflict ? `<div id="result-conflict" tabindex="-1" autofocus><p>El resultado cambió desde que abriste el partido.</p><p>${options.conflict}</p></div>` : ""}
      <p data-result-message hidden></p>
      <form method="post" action="/admin/torneos/t/partidos/${id}/resultado?dia=2027-02-13" data-result-form data-best-of="3" data-targets="12,12,7">
        <input type="hidden" name="seenVersion" value="1">
        <input type="hidden" name="seenUpdatedAt" value="">
        <input type="hidden" name="seenNumber" value="${id}">
        <div data-scoreboard>
          ${values.map(([a, b], index) => setLine(index + 1, a, b)).join("")}
        </div>
        ${values.map((_, index) => `<p data-set-error="${index + 1}" hidden></p>`).join("")}
        <p data-skipped-sets aria-live="polite"></p>
        <input name="note" value="">
        <button type="submit" name="accion" value="guardar" data-busy-label="Guardando…">Guardar</button>
      </form>
      <a href="/admin/torneos/t/partidos/${id}?dia=2027-02-13" data-result-edit>Editar fecha, parejas o nota</a>
    </div></main></body></html>`;
};

/** "Faltan las parejas", as ResultPanel draws it. */
const noSidesPage = () => `<!DOCTYPE html><html><body><main>
  <div data-result-panel data-match-id="1">
    <p>Faltan las parejas.</p>
    <a href="/admin/torneos/t/partidos/1?dia=2027-02-13" data-result-edit>Editar fecha, parejas o nota</a>
    <a href="/admin/torneos/t/partidos?dia=2027-02-13#partido-1" data-result-cancel>Volver a los partidos</a>
  </div></main></body></html>`;

/** "Borrar resultado"'s confirmation, as ResultPanel draws it. */
const confirmClearPage = (id = 1) => `<!DOCTYPE html><html><body><main>
  <div data-result-panel data-match-id="${id}">
    <form method="post" action="/admin/torneos/t/partidos/${id}/resultado?dia=2027-02-13" data-result-form>
      <input type="hidden" name="seenVersion" value="1">
      <button type="submit" name="accion" value="borrar-confirmado" data-busy-label="Borrando…">Sí, borrar el resultado</button>
      <a href="/admin/torneos/t/partidos/${id}/resultado?dia=2027-02-13" data-result-reload>No, volver al resultado</a>
    </form>
  </div></main></body></html>`;

/** The answer to a save, as ResultSaved draws it. */
const savedAnswer = (
  options: {
    id?: number;
    next?: number;
    /** The matches still in the list (default: 1 and 4). */
    listed?: number[];
    /** The matches missing their result now (default: 4). */
    forgotten?: number[];
    notice?: string;
    cut?: boolean;
  } = {}
) => {
  const { id = 1, next, cut = false } = options;
  const { listed = [1, 4], forgotten = [4] } = options;
  const notice =
    options.notice ??
    (next
      ? "Se guardó el resultado"
      : "Se guardó el resultado. Más abajo en la lista no hay partidos listos para cargar.");
  const html = `<!DOCTYPE html><html><body><main>
  <div data-result-saved data-outcome="saved" data-listed="${listed.join(" ")}" data-played="${id}" ${next ? `data-next="${next}"` : ""} data-list="/admin/torneos/t/partidos?dia=2027-02-13&falta=si">
    <ul data-saved-card>${card(id, false, "12-8, 12-10")}</ul>
    <div data-saved-marks>${forgotten.map(mark).join("")}</div>
    <ul data-saved-days>${chip(forgotten.length > 0)}</ul>
    <div data-missing-slot>${forgotten.length ? toggle(forgotten.length) : ""}</div>
    <div data-saved-notice><div id="result-notice" tabindex="-1">${notice}</div></div>
    <span hidden data-fragment-end></span>
  </div></main></body></html>`;
  // Cut short: the connection dropped before the end marker.
  return cut ? html.slice(0, html.indexOf("<div data-saved-notice>")) : html;
};

/** A refusal page (src/server/access/responses.ts, or the screen's own). */
const refusalPage = (message: string) =>
  `<!DOCTYPE html><html><body><main><h1>No</h1><p data-refusal-message>${message}</p></main></body></html>`;

type Reply = {
  html?: string;
  status?: number;
  redirected?: boolean;
  url?: string;
};
/** A reply, a function that makes one, or "hang" (until the time limit). */
type Answer = string | Reply | "hang" | (() => Promise<string | Reply>);
let answers: Answer[] = [];
const requests: { url: string; init?: RequestInit }[] = [];
const navigated: string[] = [];
const navigate = dialogEnvironment.navigate;

beforeEach(() => {
  answers = [];
  requests.length = 0;
  navigated.length = 0;
  dialogEnvironment.navigate = url => void navigated.push(url);
  // The page before the list, then the list's own entry: whatever earlier
  // tests left behind is below both, so Back from the list lands on a
  // plain page, never on an old dialog's entry.
  history.pushState({ before: true }, "", "/admin/torneos/t");
  history.pushState({ list: true }, "", "/admin/torneos/t/partidos");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      const next = answers.shift();
      if (next === undefined) throw new Error(`no answer for ${url}`);
      if (next === "hang")
        return new Promise((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          )
        );
      const made = typeof next === "function" ? await next() : next;
      const reply: Reply = typeof made === "string" ? { html: made } : made;
      return {
        status: reply.status ?? 200,
        redirected: reply.redirected ?? false,
        url: reply.url ?? `https://paleta.example.com${url}`,
        text: async () => reply.html ?? "",
      } as unknown as Response;
    })
  );
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (!globalThis.CSS?.escape)
    vi.stubGlobal("CSS", { escape: (value: string) => value });
  dialogEnvironment.navigate = navigate;
  // Let any history traversal still on its way land in this test.
  await new Promise(resolve => setTimeout(resolve, 0));
});

const entryOf = () =>
  (history.state as Record<string, unknown> | null)?.resultDialog;
/** On the list's own entry (the dialog's entry copies its state, plus a token). */
const onList = () =>
  (history.state as { list?: boolean } | null)?.list === true &&
  entryOf() === undefined;

const tap = (id: number) =>
  document
    .querySelector<HTMLAnchorElement>(
      `[data-match-id="${id}"] a[data-result-link]`
    )!
    .click();

async function openOn(
  id = 1,
  page = resultPage({ id }),
  ids: number[] = [1, 4],
  marked = ids
) {
  answers.push(page);
  const drawn = drawList(ids, marked);
  tap(id);
  await vi.waitFor(() =>
    expect(drawn.slot.querySelector("[data-result-form]")).not.toBeNull()
  );
  return drawn;
}

function type(slot: HTMLElement, name: string, value: string) {
  const input = slot.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function typeResult(slot: HTMLElement, sets: [string, string][]) {
  sets.forEach(([a, b], index) => {
    type(slot, `set${index + 1}a`, a);
    type(slot, `set${index + 1}b`, b);
  });
}

const save = (slot: HTMLElement) =>
  slot.querySelector<HTMLButtonElement>('button[value="guardar"]')!.click();

const messageOf = (slot: HTMLElement) =>
  slot.querySelector<HTMLElement>("[data-result-message]")!;

/** The reply's message once it shows, with the form given back. */
async function failedWith(slot: HTMLElement, dialog: HTMLDialogElement) {
  const message = messageOf(slot);
  await vi.waitFor(() => expect(message.hidden).toBe(false));
  expect(dialog.open).toBe(true);
  const input = slot.querySelector<HTMLInputElement>('input[name="set1b"]')!;
  expect(input.value).toBe("3");
  expect(input.disabled).toBe(false);
  return message;
}

describe("the result dialog", () => {
  it("opens over the list on a tap, with the result screen's form, on its own history entry", async () => {
    const { dialog, slot } = await openOn(1);

    expect(dialog.open).toBe(true);
    expect(requests[0].url).toContain("/admin/torneos/t/partidos/1/resultado");
    expect(slot.querySelector("[data-result-edit]")?.textContent).toContain(
      "Editar fecha, parejas o nota"
    );
    // Every set shows; only set 1 takes games until it is valid.
    const lines = [
      ...slot.querySelectorAll<HTMLFieldSetElement>("[data-set-line]"),
    ];
    expect(lines.map(line => line.hidden)).toEqual([false, false, false]);
    expect(lines.map(line => line.disabled)).toEqual([false, true, true]);
    // Its own entry, keeping the list's state (Astro's router reads it).
    expect(entryOf()).toEqual(expect.any(String));
    expect((history.state as { list?: boolean }).list).toBe(true);
  });

  it("enables the third set once the first two are split", async () => {
    const { slot } = await openOn(1);
    typeResult(slot, [
      ["12", "8"],
      ["8", "12"],
    ]);

    const third = slot.querySelector<HTMLFieldSetElement>(
      '[data-set-line="3"]'
    )!;
    expect(third.disabled).toBe(false);
  });

  it("shows a refused result under the scoreboard, naming its set, sending nothing", async () => {
    const { dialog, slot } = await openOn(1);
    typeResult(slot, [
      ["11", "9"],
      ["12", "3"],
    ]);

    save(slot);

    const error = slot.querySelector<HTMLElement>('[data-set-error="1"]')!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe(`Set 1: ${RESULT_MESSAGES.target(12)}`);
    expect(requests).toHaveLength(1);
    expect(dialog.open).toBe(true);
  });

  it("never posts the third set after a split result is corrected to 2-0", async () => {
    const { slot } = await openOn(
      1,
      resultPage({
        values: [
          ["12", "8"],
          ["8", "12"],
          ["7", "5"],
        ],
      })
    );
    type(slot, "set2a", "12");
    type(slot, "set2b", "8");
    answers.push(savedAnswer({ next: 4 }));

    save(slot);

    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const body = new URLSearchParams(String(requests[1].init?.body));
    expect(body.get("set2a")).toBe("12");
    expect(body.has("set3a")).toBe(false);
    expect(body.has("set3b")).toBe(false);
  });

  it("sends no games of a set that no longer plays, and says so first", async () => {
    const { slot } = await openOn(
      1,
      resultPage({
        values: [
          ["12", "5"],
          ["5", "12"],
          ["12", "3"],
        ],
      })
    );
    // Set 1 becomes 5-12: B won 2-0, so set 3 no longer plays.
    type(slot, "set1a", "5");
    type(slot, "set1b", "12");
    expect(slot.querySelector("[data-skipped-sets]")?.textContent).toBe(
      "El set 3 no se va a guardar."
    );
    expect(
      slot.querySelector<HTMLInputElement>('input[name="set3a"]')!.value
    ).toBe("12");
    answers.push(savedAnswer({ next: 4 }));

    save(slot);

    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const body = new URLSearchParams(String(requests[1].init?.body));
    expect([body.get("set1a"), body.get("set1b")]).toEqual(["5", "12"]);
    expect(body.has("set3a")).toBe(false);
    expect(body.has("set3b")).toBe(false);
  });

  describe("saving", () => {
    it("saves with fetch, swaps in the server's card, chip, count and notice, closes, and moves to the next match", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      let answer!: (html: string) => void;
      answers.push(() => new Promise<string>(resolve => (answer = resolve)));

      save(slot);

      // While the server works: "Guardando…", inputs disabled, the list as it was.
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      const button = slot.querySelector<HTMLButtonElement>(
        'button[value="guardar"]'
      )!;
      expect(button.textContent).toBe("Guardando…");
      expect(
        slot.querySelector<HTMLInputElement>('input[name="set1a"]')!.disabled
      ).toBe(true);
      expect(
        document.querySelector('[data-match-id="1"]')?.textContent
      ).not.toContain("12-8");

      const sent = requests[1];
      expect(sent.init?.method).toBe("POST");
      expect(
        (sent.init?.headers as Record<string, string>)[FRAGMENT_HEADER]
      ).toBe("resultado");
      const body = new URLSearchParams(String(sent.init?.body));
      expect(body.get("set1a")).toBe("12");
      expect(body.get("accion")).toBe("guardar");
      // The hidden third set is never posted.
      expect(body.has("set3a")).toBe(false);

      answer(savedAnswer({ next: 4 }));

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      expect(
        document.querySelector('[data-match-id="1"]')?.textContent
      ).toContain("12-8, 12-10");
      expect(document.querySelector("[data-missing-toggle]")?.textContent).toBe(
        "Falta resultado (1)"
      );
      // The same notice as the plain form's return.
      expect(
        document.querySelector("[data-result-notices]")?.textContent
      ).toContain("Se guardó el resultado");
      expect(document.activeElement).toBe(
        document.querySelector('[data-match-id="4"] a[data-result-link]')
      );
    });

    describe("the other matches", () => {
      /** The cards with the mark, the red day and the count, as drawn now. */
      const marks = () => ({
        cards: [
          ...document.querySelectorAll<HTMLElement>("[data-match-row]"),
        ].flatMap(row =>
          row.querySelector("[data-missing-result]")
            ? [Number(row.dataset.matchId)]
            : []
        ),
        redDay:
          document.querySelector("[data-day-strip] [data-missing-dot]") !==
          null,
        toggle:
          document.querySelector("[data-match-filters] [data-missing-toggle]")
            ?.textContent ?? null,
      });

      it("get their mark, the red day and the count from the answer, without loading the list", async () => {
        const { dialog, slot } = await openOn(
          4,
          resultPage({ id: 4 }),
          [1, 2, 4],
          []
        );
        typeResult(slot, [
          ["12", "8"],
          ["12", "10"],
        ]);
        answers.push(
          savedAnswer({ id: 4, listed: [1, 2, 4], forgotten: [1, 2] })
        );

        save(slot);

        await vi.waitFor(() => expect(dialog.open).toBe(false));
        expect(marks()).toEqual({
          cards: [1, 2],
          redDay: true,
          toggle: "Falta resultado (2)",
        });
        expect(requests).toHaveLength(2);
        expect(navigated).toEqual([]);
      });

      it("lose them when the later result is cleared", async () => {
        const { dialog, slot } = await openOn(
          4,
          confirmClearPage(4),
          [1, 2, 4],
          [1, 2]
        );
        answers.push(savedAnswer({ id: 4, listed: [1, 2, 4], forgotten: [] }));

        slot
          .querySelector<HTMLButtonElement>(
            'button[value="borrar-confirmado"]'
          )!
          .click();

        await vi.waitFor(() => expect(dialog.open).toBe(false));
        expect(marks()).toEqual({ cards: [], redDay: false, toggle: null });
      });

      it("leave the list when they no longer pass its filters", async () => {
        const { dialog, slot } = await openOn(
          1,
          resultPage({ id: 1 }),
          [1, 2, 4]
        );
        typeResult(slot, [
          ["12", "8"],
          ["12", "10"],
        ]);
        answers.push(savedAnswer({ next: 4, listed: [4], forgotten: [4] }));

        save(slot);

        await vi.waitFor(() => expect(dialog.open).toBe(false));
        expect(
          [...document.querySelectorAll<HTMLElement>("[data-match-row]")].map(
            row => row.dataset.matchId
          )
        ).toEqual(["4"]);
      });
    });

    it("pops its history entry after a save, so Back then leaves the list", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      answers.push(savedAnswer({ next: 4 }));
      save(slot);
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));
      expect(entryOf()).toBeUndefined();

      const routed = vi.fn();
      window.addEventListener("popstate", routed);
      history.back();
      await vi.waitFor(() => expect(routed).toHaveBeenCalled());
      window.removeEventListener("popstate", routed);
    });

    it("shows the success notice at the top and focuses it when no match is left to load", async () => {
      const { dialog, slot } = await openOn(4);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      answers.push(savedAnswer({ id: 4 }));

      save(slot);

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      expect(
        document.querySelector("[data-result-notices]")?.textContent
      ).toContain("no hay partidos listos para cargar");
      expect(document.activeElement?.id).toBe("result-notice");
    });

    it("shows the list's empty state when the save takes its last card out", async () => {
      const { dialog, slot } = await openOn(1, resultPage({ id: 1 }), [1]);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      answers.push(savedAnswer({ listed: [] }));

      save(slot);

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      const list = document.querySelector("[data-match-list]")!;
      expect(list.querySelector("[data-match-row]")).toBeNull();
      expect(list.textContent).toContain("No hay partidos con esos filtros.");
      expect(list.querySelector("a")?.textContent).toBe("Quitar los filtros");
    });

    it("loads the list again when the answer is cut short", async () => {
      const { slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      answers.push(savedAnswer({ next: 4, cut: true }));

      save(slot);

      await vi.waitFor(() =>
        expect(navigated).toEqual([
          "/admin/torneos/t/partidos?dia=2027-02-13&falta=si",
        ])
      );
      expect(
        document.querySelector('[data-match-id="1"]')?.textContent
      ).not.toContain("12-8");
    });

    it("keeps Falta resultado in its posts through two saves in a row", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      answers.push(savedAnswer({ next: 4 }));
      save(slot);
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));

      answers.push(resultPage({ id: 4 }));
      tap(4);
      await vi.waitFor(() =>
        expect(
          slot.querySelector('[data-result-panel][data-match-id="4"]')
        ).not.toBeNull()
      );
      typeResult(slot, [
        ["12", "1"],
        ["12", "2"],
      ]);
      answers.push(savedAnswer({ id: 4 }));
      save(slot);
      await vi.waitFor(() => expect(dialog.open).toBe(false));

      // Each post goes to the form's own action, filters and all.
      expect(requests.map(r => r.url)).toEqual([
        "http://localhost:3000/admin/torneos/t/partidos/1/resultado?dia=2027-02-13",
        "http://localhost:3000/admin/torneos/t/partidos/1/resultado?dia=2027-02-13",
        "http://localhost:3000/admin/torneos/t/partidos/4/resultado?dia=2027-02-13",
        "http://localhost:3000/admin/torneos/t/partidos/4/resultado?dia=2027-02-13",
      ]);
      expect(entryOf()).toBeUndefined();
    });
  });

  describe("refusals and failures", () => {
    it("keeps the dialog open with the message and the stored result on a conflict, keeping what was typed", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      answers.push(
        resultPage({
          conflict: "Resultado guardado ahora: 12-8, 12-10.",
          values: [
            ["12", "3"],
            ["12", "4"],
            ["", ""],
          ],
        })
      );

      save(slot);

      await vi.waitFor(() =>
        expect(slot.querySelector("#result-conflict")).not.toBeNull()
      );
      expect(dialog.open).toBe(true);
      expect(slot.textContent).toContain("12-8, 12-10");
      expect(
        slot.querySelector<HTMLInputElement>('input[name="set1b"]')!.value
      ).toBe("3");
      expect(document.activeElement?.id).toBe("result-conflict");
      expect(
        document.querySelector('[data-match-id="1"]')?.textContent
      ).not.toContain("12-8");
    });

    it("says to check the connection only when the network fails", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      answers.push(() => Promise.reject(new TypeError("Failed to fetch")));

      save(slot);

      const message = await failedWith(slot, dialog);
      expect(message.textContent).toBe(DIALOG_MESSAGES.saveFailed);
    });

    it("says it is our problem on a server error", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      answers.push({ html: "<p>Internal error</p>", status: 500 });

      save(slot);

      const message = await failedWith(slot, dialog);
      expect(message.textContent).toBe(DIALOG_MESSAGES.saveBroke);
      expect(message.textContent).not.toContain("conexión");
    });

    it.each([403, 409, 503])(
      "shows a %i refusal page's own message",
      async status => {
        const { dialog, slot } = await openOn(1);
        typeResult(slot, [
          ["12", "3"],
          ["12", "4"],
        ]);
        answers.push({
          html: refusalPage(`Mensaje propio ${status}.`),
          status,
        });

        save(slot);

        const message = await failedWith(slot, dialog);
        expect(message.textContent).toBe(`Mensaje propio ${status}.`);
      }
    );

    it("says the session ended, with a way to sign in, keeping what was typed", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      answers.push({
        html: "<main><h1>Ingresar</h1></main>",
        redirected: true,
        url: "https://paleta.example.com/ingresar?volver=%2Fadmin",
      });

      save(slot);

      const message = await failedWith(slot, dialog);
      expect(message.textContent).toContain(DIALOG_MESSAGES.signedOut);
      const link = message.querySelector("a")!;
      expect(link.textContent).toBe(DIALOG_LINKS.signIn);
      expect(link.getAttribute("href")).toMatch(/^\/ingresar\?volver=/);
    });

    it("gives the form back when anything breaks after it was disabled", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      answers.push(savedAnswer({ next: 4 }));
      vi.stubGlobal("CSS", {
        escape: () => {
          throw new Error("broken");
        },
      });

      save(slot);

      const message = await failedWith(slot, dialog);
      expect(message.textContent).toBe(DIALOG_MESSAGES.saveBroke);
    });

    it("never mentions «Guardar» when a clear fails", async () => {
      const { dialog, slot } = await openOn(1);
      answers.push(confirmClearPage());
      // "Borrar resultado" (on a stored result's form) answers the
      // confirmation.
      const form = slot.querySelector<HTMLFormElement>("[data-result-form]")!;
      const clear = document.createElement("button");
      clear.type = "submit";
      clear.name = "accion";
      clear.value = "borrar";
      form.appendChild(clear);
      clear.click();
      await vi.waitFor(() =>
        expect(
          slot.querySelector('button[value="borrar-confirmado"]')
        ).not.toBeNull()
      );
      answers.push(() => Promise.reject(new TypeError("Failed to fetch")));

      slot
        .querySelector<HTMLButtonElement>('button[value="borrar-confirmado"]')!
        .click();

      const status = dialog.querySelector<HTMLElement>("[data-result-status]")!;
      await vi.waitFor(() =>
        expect(status.textContent).toBe(DIALOG_MESSAGES.clearFailed)
      );
      expect(status.textContent).not.toContain("Guardar");
      expect(
        slot.querySelector<HTMLButtonElement>(
          'button[value="borrar-confirmado"]'
        )!.disabled
      ).toBe(false);
    });
  });

  describe("time limits", () => {
    it("gives up loading after its time limit, offering the screen itself", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      answers.push("hang");
      const { dialog, slot } = drawList();
      tap(1);

      await vi.advanceTimersByTimeAsync(TIME_LIMITS.load);

      const status = dialog.querySelector<HTMLElement>("[data-result-status]")!;
      expect(status.textContent).toBe(DIALOG_MESSAGES.openFailed);
      expect(slot.querySelector("a")?.textContent).toBe(DIALOG_LINKS.open);
      expect(slot.querySelector("a")?.getAttribute("href")).toContain(
        "/admin/torneos/t/partidos/1/resultado?dia=2027-02-13"
      );
    });

    it("gives up saving after its time limit, saying it may have landed, keeping what was typed", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "3"],
        ["12", "4"],
      ]);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      answers.push("hang");

      save(slot);
      await vi.advanceTimersByTimeAsync(TIME_LIMITS.save);

      vi.useRealTimers();
      const message = await failedWith(slot, dialog);
      expect(message.textContent).toBe(DIALOG_MESSAGES.saveTimedOut);
    });
  });

  describe("late answers", () => {
    it("never shows a load's answer after the dialog moved on to another match", async () => {
      answers.push(resultPage({ id: 4 }));
      const { dialog, slot } = drawList();
      let first!: (html: string) => void;
      answers.unshift(() => new Promise<string>(resolve => (first = resolve)));
      tap(1);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      dialog.querySelector<HTMLButtonElement>("[data-result-close]")!.click();
      await vi.waitFor(() => expect(dialog.open).toBe(false));

      tap(4);
      await vi.waitFor(() =>
        expect(
          slot.querySelector('[data-result-panel][data-match-id="4"]')
        ).not.toBeNull()
      );
      first(resultPage({ id: 1 }));
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(
        slot.querySelector('[data-result-panel][data-match-id="1"]')
      ).toBeNull();
      expect(dialog.open).toBe(true);
    });

    it("never lets a late save close a dialog opened since, but still updates the list", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      let late!: (html: string) => void;
      answers.push(() => new Promise<string>(resolve => (late = resolve)));
      save(slot);
      await vi.waitFor(() => expect(requests).toHaveLength(2));

      dialog.querySelector<HTMLButtonElement>("[data-result-close]")!.click();
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      answers.push(resultPage({ id: 4 }));
      tap(4);
      await vi.waitFor(() =>
        expect(
          slot.querySelector('[data-result-panel][data-match-id="4"]')
        ).not.toBeNull()
      );

      late(savedAnswer({ next: 4 }));
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-match-id="1"]')?.textContent
        ).toContain("12-8, 12-10")
      );
      expect(dialog.open).toBe(true);
      expect(entryOf()).toEqual(expect.any(String));
    });

    it("loads the list again when a late save's answer is cut short, even after the dialog moved on", async () => {
      const { dialog, slot } = await openOn(1);
      typeResult(slot, [
        ["12", "8"],
        ["12", "10"],
      ]);
      let late!: (html: string) => void;
      answers.push(() => new Promise<string>(resolve => (late = resolve)));
      save(slot);
      await vi.waitFor(() => expect(requests).toHaveLength(2));

      dialog.querySelector<HTMLButtonElement>("[data-result-close]")!.click();
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      answers.push(resultPage({ id: 4 }));
      tap(4);
      await vi.waitFor(() =>
        expect(
          slot.querySelector('[data-result-panel][data-match-id="4"]')
        ).not.toBeNull()
      );

      late(savedAnswer({ next: 4, cut: true }));

      // The save landed but its card is missing: the list is drawn again.
      await vi.waitFor(() =>
        expect(navigated).toEqual([
          "/admin/torneos/t/partidos?dia=2027-02-13&falta=si",
        ])
      );
    });
  });

  describe("Back and history", () => {
    it("closes on Back instead of leaving the list", async () => {
      const { dialog } = await openOn(1);
      const routed = vi.fn();
      // Astro's router listens on window too; Back must not reach it.
      window.addEventListener("popstate", routed);

      history.back();

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      expect(routed).not.toHaveBeenCalled();
      expect(onList()).toBe(true);
      window.removeEventListener("popstate", routed);
    });

    it("closes on Volver a los partidos (a match without its pairs), back on the list's own entry", async () => {
      answers.push(noSidesPage());
      const { dialog, slot } = drawList();
      tap(1);
      await vi.waitFor(() =>
        expect(slot.querySelector("[data-result-cancel]")).not.toBeNull()
      );
      const href = location.href;

      slot.querySelector<HTMLAnchorElement>("[data-result-cancel]")!.click();

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));
      expect(location.href).toBe(href);
    });

    it("closes on Escape through history too", async () => {
      const { dialog } = await openOn(1);

      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));
      expect(entryOf()).toBeUndefined();
    });

    it("leaves exactly one entry after open, close and open again", async () => {
      const { dialog, slot } = await openOn(1);
      dialog.querySelector<HTMLButtonElement>("[data-result-close]")!.click();
      await vi.waitFor(() => expect(onList()).toBe(true));

      answers.push(resultPage({ id: 4 }));
      tap(4);
      await vi.waitFor(() =>
        expect(
          slot.querySelector('[data-result-panel][data-match-id="4"]')
        ).not.toBeNull()
      );
      expect(entryOf()).toEqual(expect.any(String));

      history.back();
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      // One Back is enough: the list's own entry, not one of the dialog's.
      await vi.waitFor(() => expect(onList()).toBe(true));
      expect(entryOf()).toBeUndefined();
    });

    it("adds no second entry when a card is tapped while the dialog is open", async () => {
      const { dialog } = await openOn(1);
      answers.push(resultPage({ id: 4 }));
      tap(4);
      await vi.waitFor(() => expect(requests).toHaveLength(2));

      history.back();
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));
    });

    it("closes once when Cerrar is tapped twice before Back lands", async () => {
      const { dialog } = await openOn(1);
      const close = dialog.querySelector<HTMLButtonElement>(
        "[data-result-close]"
      )!;

      close.click();
      close.click();

      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await new Promise(resolve => setTimeout(resolve, 0));
      // A second Back would have left the list's own entry.
      expect(onList()).toBe(true);
    });

    it("stays on the list, closed, when Forward lands on a closed dialog's entry", async () => {
      const { dialog } = await openOn(1);
      history.back();
      await vi.waitFor(() => expect(dialog.open).toBe(false));
      await vi.waitFor(() => expect(onList()).toBe(true));
      const routed = vi.fn();
      window.addEventListener("popstate", routed);

      history.forward();

      await vi.waitFor(() => expect(entryOf()).toEqual(expect.any(String)));
      expect(routed).not.toHaveBeenCalled();
      expect(dialog.open).toBe(false);
      window.removeEventListener("popstate", routed);
    });
  });
});
