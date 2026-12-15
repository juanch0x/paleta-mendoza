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
import { FRAGMENT_HEADER } from "../../../server/admin/result-fragment";
import { DIALOG_MESSAGES, setUpResultDialog } from "./result-dialog";

// The dialog on a page shaped as the matches page draws it (index.astro,
// MatchRow, MatchFilterBar, ResultDialog), and the result screen's answers
// shaped as ResultPanel and ResultSaved draw them: the same `data-` hooks.
// Keep them in step. jsdom has no `showModal`, so the test gives
// `<dialog>` a minimal one.

beforeAll(() => {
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
});

const card = (id: number, missing: boolean, result = "") => `
  <li id="partido-${id}" data-match-row data-match-id="${id}">
    <a href="/admin/torneos/t/partidos/${id}/resultado?dia=2027-02-13" data-result-link>
      ${missing ? '<span data-missing-result aria-hidden="true">!</span>' : ""}
      Partido ${id} ${result}
    </a>
  </li>`;

const chip = (missing: boolean) => `
  <li class="flex" data-day-item="2027-02-13">
    <a href="?dia=2027-02-13" data-day-chip aria-label="Sábado 13/2${missing ? ", falta cargar resultados" : ""}">
      ${missing ? '<span data-missing-dot aria-hidden="true"></span>' : ""}Sáb
    </a>
  </li>`;

const toggle = (count: number) =>
  `<a href="?falta=si" data-missing-toggle>Falta resultado (${count})</a>`;

function drawList() {
  document.body.innerHTML = `
    <main>
      <div data-result-notices></div>
      <nav data-match-filters>
        <ul data-day-strip>${chip(true)}</ul>
        <div data-missing-slot>${toggle(2)}</div>
      </nav>
      <div data-match-list>
        <section><h2>Sábado</h2><ul>${card(1, true)}${card(4, true)}</ul></section>
      </div>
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

const setLine = (set: number, a = "", b = "", error = "") => `
  <fieldset id="set-${set}" data-set-line="${set}">
    <legend>Set ${set}</legend>
    <input name="set${set}a" value="${a}" data-games>
    <input name="set${set}b" value="${b}" data-games>
    <p data-set-error ${error ? "" : "hidden"}>${error}</p>
  </fieldset>`;

/** The result screen as the page draws it, around ResultPanel's markup. */
const resultPage = (
  options: { conflict?: string; values?: [string, string][] } = {}
) => {
  const values = options.values ?? [
    ["", ""],
    ["", ""],
    ["", ""],
  ];
  return `<!DOCTYPE html><html><body><main><h1>Resultado</h1>
    <div data-result-panel data-match-id="1">
      ${options.conflict ? `<div id="result-conflict" tabindex="-1" autofocus><p>Alguien cargó otro resultado mientras tanto.</p><p>${options.conflict}</p></div>` : ""}
      <p data-result-message hidden></p>
      <form method="post" action="/admin/torneos/t/partidos/1/resultado?dia=2027-02-13" data-result-form data-best-of="3" data-targets="12,12,7">
        <input type="hidden" name="seenVersion" value="1">
        <input type="hidden" name="seenUpdatedAt" value="">
        <input type="hidden" name="seenNumber" value="1">
        ${values.map(([a, b], index) => setLine(index + 1, a, b)).join("")}
        <input name="note" value="">
        <button type="submit" name="accion" value="guardar" data-busy-label="Guardando…">Guardar</button>
        <a href="/admin/torneos/t/partidos?dia=2027-02-13#partido-1" data-result-cancel>Cancelar</a>
      </form>
      <a href="/admin/torneos/t/partidos/1?dia=2027-02-13" data-result-edit>Editar fecha, parejas o nota</a>
    </div></main></body></html>`;
};

/** The answer to a save, as ResultSaved draws it. */
const savedAnswer = (next?: number) => `<!DOCTYPE html><html><body><main>
  <div data-result-saved data-outcome="saved" data-listed="true" ${next ? `data-next="${next}"` : ""} data-list="/admin/torneos/t/partidos?dia=2027-02-13">
    <ul data-saved-card>${card(1, false, "12-8, 12-10")}</ul>
    <ul data-saved-chip>${chip(true)}</ul>
    <div data-missing-slot>${toggle(1)}</div>
    <div data-saved-notice><div id="result-notice" tabindex="-1">Se guardó el resultado. No quedan partidos sin resultado en esta lista.</div></div>
  </div></main></body></html>`;

type Answer = string | (() => Promise<string>);
let answers: Answer[] = [];
const requests: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  answers = [];
  requests.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      const next = answers.shift();
      if (next === undefined) throw new Error(`no answer for ${url}`);
      const text = typeof next === "string" ? next : await next();
      return new Response(text, { headers: { "Content-Type": "text/html" } });
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const tap = (id: number) =>
  document
    .querySelector<HTMLAnchorElement>(
      `[data-match-id="${id}"] a[data-result-link]`
    )!
    .click();

async function openOn(id = 1) {
  answers.push(resultPage());
  const drawn = drawList();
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

const save = (slot: HTMLElement) =>
  slot.querySelector<HTMLButtonElement>('button[value="guardar"]')!.click();

describe("the result dialog", () => {
  it("opens over the list on a tap, with the result screen's form, and adds a history entry", async () => {
    const length = history.length;
    const { dialog, slot } = await openOn(1);

    expect(dialog.open).toBe(true);
    expect(requests[0].url).toContain("/admin/torneos/t/partidos/1/resultado");
    expect(slot.querySelector("[data-result-edit]")?.textContent).toContain(
      "Editar fecha, parejas o nota"
    );
    // Sets 1 and 2 show; the third waits for a split.
    const lines = [
      ...slot.querySelectorAll<HTMLFieldSetElement>("[data-set-line]"),
    ];
    expect(lines.map(line => line.hidden)).toEqual([false, false, true]);
    expect(history.length).toBe(length + 1);
  });

  it("shows the third set once the first two are split", async () => {
    const { slot } = await openOn(1);
    type(slot, "set1a", "12");
    type(slot, "set1b", "8");
    type(slot, "set2a", "8");
    type(slot, "set2b", "12");

    const third = slot.querySelector<HTMLFieldSetElement>(
      '[data-set-line="3"]'
    )!;
    expect(third.hidden).toBe(false);
    expect(third.disabled).toBe(false);
  });

  it("closes on Back instead of leaving the list", async () => {
    const { dialog } = await openOn(1);
    const routed = vi.fn();
    // Astro's router listens on window too; Back must not reach it.
    window.addEventListener("popstate", routed);

    history.back();

    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(routed).not.toHaveBeenCalled();
    window.removeEventListener("popstate", routed);
  });

  it("shows a refused result next to its set at once, sending nothing", async () => {
    const { dialog, slot } = await openOn(1);
    type(slot, "set1a", "11");
    type(slot, "set1b", "9");
    type(slot, "set2a", "12");
    type(slot, "set2b", "3");

    save(slot);

    const error = slot.querySelector<HTMLElement>(
      '[data-set-line="1"] [data-set-error]'
    )!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe(RESULT_MESSAGES.target(12));
    expect(requests).toHaveLength(1);
    expect(dialog.open).toBe(true);
  });

  it("saves with fetch, swaps in the server's card, chip and count, closes, and moves to the next match", async () => {
    const { dialog, slot } = await openOn(1);
    type(slot, "set1a", "12");
    type(slot, "set1b", "8");
    type(slot, "set2a", "12");
    type(slot, "set2b", "10");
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

    answer(savedAnswer(4));

    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(
      document.querySelector('[data-match-id="1"]')?.textContent
    ).toContain("12-8, 12-10");
    expect(document.querySelector("[data-missing-toggle]")?.textContent).toBe(
      "Falta resultado (1)"
    );
    expect(document.activeElement).toBe(
      document.querySelector('[data-match-id="4"] a[data-result-link]')
    );
  });

  it("shows the success notice at the top when no match is left to load", async () => {
    const { dialog, slot } = await openOn(4);
    type(slot, "set1a", "12");
    type(slot, "set1b", "8");
    type(slot, "set2a", "12");
    type(slot, "set2b", "10");
    answers.push(savedAnswer());

    save(slot);

    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(
      document.querySelector("[data-result-notices]")?.textContent
    ).toContain("No quedan partidos sin resultado");
  });

  it("keeps the dialog open with the message and the stored result on a conflict, keeping what was typed", async () => {
    const { dialog, slot } = await openOn(1);
    type(slot, "set1a", "12");
    type(slot, "set1b", "3");
    type(slot, "set2a", "12");
    type(slot, "set2b", "4");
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
    expect(slot.textContent).toContain(
      "Alguien cargó otro resultado mientras tanto."
    );
    expect(slot.textContent).toContain("12-8, 12-10");
    expect(
      slot.querySelector<HTMLInputElement>('input[name="set1b"]')!.value
    ).toBe("3");
    expect(document.activeElement?.id).toBe("result-conflict");
    expect(
      document.querySelector('[data-match-id="1"]')?.textContent
    ).not.toContain("12-8");
  });

  it("keeps the dialog open and what was typed when the network fails", async () => {
    const { dialog, slot } = await openOn(1);
    type(slot, "set1a", "12");
    type(slot, "set1b", "3");
    type(slot, "set2a", "12");
    type(slot, "set2b", "4");
    answers.push(() => Promise.reject(new TypeError("Failed to fetch")));

    save(slot);

    const message = slot.querySelector<HTMLElement>("[data-result-message]")!;
    await vi.waitFor(() => expect(message.hidden).toBe(false));
    expect(message.textContent).toBe(DIALOG_MESSAGES.saveFailed);
    expect(dialog.open).toBe(true);
    const input = slot.querySelector<HTMLInputElement>('input[name="set1b"]')!;
    expect(input.value).toBe("3");
    expect(input.disabled).toBe(false);
  });

  it("closes on Cancelar, back to the same list", async () => {
    const { dialog, slot } = await openOn(1);
    const href = location.href;

    slot.querySelector<HTMLAnchorElement>("[data-result-cancel]")!.click();

    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect(location.href).toBe(href);
  });
});
