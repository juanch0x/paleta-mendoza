// @vitest-environment jsdom
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  MatchAdminEntry,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../../data/repositories/types";
import {
  matchResultPage,
  RESULT_ACTIONS,
} from "../../../server/admin/match-result";
import { matchesPage } from "../../../server/admin/tournament-matches";
import type { Panel } from "../../../server/admin/tournaments";
import { fakeMatches, storedMatch } from "../../../tests/fake-matches";
import { fakePairs } from "../../../tests/fake-pairs";
import { addRouterForwarder } from "../../../tests/layout-popstate";
import EmptyFilters from "./EmptyFilters.astro";
import MatchFilterBar from "./MatchFilterBar.astro";
import MatchRow from "./MatchRow.astro";
import ResultDialog from "./ResultDialog.astro";
import ResultPanel from "./ResultPanel.astro";
import ResultSaved from "./ResultSaved.astro";
import { dialogEnvironment, setUpResultDialog } from "./result-dialog";

// The dialog over the real markup: the list and every answer come from the
// real handlers over a fake store, drawn by the real components. `store.rows`
// is what the server holds, so changing it while a list is on screen is
// another operator at work. Astro's router is a listener added after
// Layout.astro's, as on a page; it notes the addresses it would render.

const LIST = "/admin/torneos/t/partidos";
const ANA = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO = { pairId: 11, name: "Caro Sosa / Dani Gil" };
const WON: [number, number][] = [
  [12, 3],
  [12, 4],
];
const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const tournament: TournamentAdminRecord = {
  slug: "t",
  name: "Torneo",
  clubId: "regatas",
  clubName: "Regatas",
  status: "in_progress",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
};
const match = (
  id: number,
  scheduledAt: string,
  sets: MatchAdminEntry["sets"] = null
) => storedMatch(id, { scheduledAt, sets, sideA: ANA, sideB: CARO });

let container: AstroContainer;
let store: ReturnType<typeof fakeMatches>;
let now: Date;
let navigated: string[];
let routed: string[];
const navigate = dialogEnvironment.navigate;

const optionsFor = (request: Request, matchId?: string) => ({
  panel: admin,
  request,
  slug: "t",
  matchId,
  tournaments: {
    get: async () => tournament,
  } as unknown as TournamentAdminRepository,
  clubs: { list: async () => [] },
  pairs: fakePairs().repository,
  matches: store.repository,
  now,
  log: () => {},
});
const draw = (
  component: Parameters<AstroContainer["renderToString"]>[0],
  props: Record<string, unknown>
) => container.renderToString(component, { props });

/** The matches page at `query`, as partidos/index.astro lays it out. */
async function drawList(query = "") {
  const result = await matchesPage(
    optionsFor(new Request(`https://paleta.example.com${LIST}${query}`))
  );
  if (result.kind !== "render" || "failure" in result.view)
    throw new Error("expected the list");
  const { list } = result.view;
  const groups = await Promise.all(
    list.groups.map(async group => {
      const rows = await Promise.all(
        group.rows.map(row => draw(MatchRow, { row }))
      );
      return `<section><ul>${rows.join("")}</ul></section>`;
    })
  );
  document.body.innerHTML = `
    <div data-result-notices></div>
    ${await draw(MatchFilterBar, { bar: list.filters })}
    <div data-match-list>${groups.join("")}</div>
    <template data-empty-list>${await draw(EmptyFilters, { clearHref: list.clearHref })}</template>
    ${await draw(ResultDialog, {})}`;
  setUpResultDialog();
}

/** Goes to the list as the router does: address first, then the page. */
async function visitList(query = "") {
  history.pushState({}, "", LIST + query);
  await drawList(query);
}

/** Leaves for a page without the dialog, as the router does. */
function visitOther(path: string) {
  document.dispatchEvent(new Event("astro:before-preparation"));
  history.pushState({}, "", path);
  document.body.innerHTML = "<h1>Otra página</h1>";
  setUpResultDialog();
}

beforeAll(async () => {
  addRouterForwarder();
  window.addEventListener("popstate", () =>
    routed.push(location.pathname + location.search)
  );
  const proto = HTMLDialogElement.prototype;
  Object.defineProperty(proto, "open", {
    configurable: true,
    get(this: HTMLDialogElement) {
      return this.hasAttribute("open");
    },
  });
  proto.showModal = function () {
    this.setAttribute("open", "");
  };
  proto.close = function () {
    this.removeAttribute("open");
  };
  Element.prototype.scrollIntoView = () => {};
  if (!globalThis.CSS?.escape)
    vi.stubGlobal("CSS", { escape: (value: string) => value });
  container = await AstroContainer.create();
});

beforeEach(() => {
  routed = [];
  navigated = [];
  dialogEnvironment.navigate = url => void navigated.push(url);
  // Saturday 13 February 2027, 12:00 in Mendoza.
  now = new Date("2027-02-13T15:00:00Z");
  store = fakeMatches([
    match(1, "2027-02-13T09:00"),
    match(2, "2027-02-13T10:00"),
    match(3, "2027-02-13T11:00"),
    match(4, "2027-02-14T09:00"),
  ]);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const address = new URL(url, "https://paleta.example.com");
    const id = address.pathname.split("/").at(-2);
    // Node's Request does not know jsdom's URLSearchParams or AbortSignal.
    const request = new Request(address, {
      method: init?.method,
      headers: {
        ...(init?.headers as Record<string, string>),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      ...(init?.body && { body: String(init.body) }),
    });
    const result = await matchResultPage(optionsFor(request, id));
    if (result.kind !== "render" || !("step" in result.view))
      throw new Error(`unexpected answer: ${JSON.stringify(result)}`);
    const { view } = result;
    const html = await draw(view.step === "saved" ? ResultSaved : ResultPanel, {
      view,
    });
    return { status: result.status, redirected: false, text: async () => html };
  });
});

afterEach(() => {
  dialogEnvironment.navigate = navigate;
});

const dialog = () =>
  document.querySelector<HTMLDialogElement>("[data-result-dialog]")!;
const cards = () =>
  [...document.querySelectorAll<HTMLElement>("[data-match-row]")].map(
    row =>
      `${row.dataset.matchId}${row.querySelector("[data-missing-result]") ? "!" : ""}`
  );
const toggle = () =>
  document
    .querySelector("[data-match-filters] [data-missing-toggle]")
    ?.textContent?.replace(/\s+/g, " ")
    .trim();

async function open(id: number) {
  document
    .querySelector<HTMLElement>(`[data-match-id="${id}"] [data-result-link]`)!
    .click();
  await vi.waitFor(() =>
    expect(dialog().querySelector("[data-result-form]")).not.toBeNull()
  );
}
const button = (action: string) =>
  dialog().querySelector<HTMLButtonElement>(`button[value="${action}"]`)!;
async function save(id: number) {
  await open(id);
  for (const [name, value] of [
    ["set1a", "12"],
    ["set1b", "3"],
    ["set2a", "12"],
    ["set2b", "4"],
  ]) {
    const input = dialog().querySelector<HTMLInputElement>(
      `input[name="${name}"]`
    )!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  button(RESULT_ACTIONS.save).click();
  await vi.waitFor(() => expect(dialog().open).toBe(false));
}
const back = async () => {
  const landed = new Promise(resolve =>
    window.addEventListener("popstate", resolve, { capture: true, once: true })
  );
  history.back();
  // The dialog may stop the event: a turn later it has landed either way.
  await Promise.race([landed, new Promise(r => setTimeout(r, 50))]);
};

describe("the dialog over the real list", () => {
  it("marks and unmarks earlier matches in place, without loading the list", async () => {
    await visitList("?dia=todos");
    const list = document.querySelector("[data-match-list]");

    await save(3);
    expect(cards()).toEqual(["1!", "2!", "3", "4"]);
    expect(toggle()).toBe("Falta resultado (2)");
    expect(document.activeElement?.closest("li")?.id).toBe("partido-4");

    await open(3);
    button(RESULT_ACTIONS.clear).click();
    await vi.waitFor(() =>
      expect(button(RESULT_ACTIONS.confirmClear)).not.toBeNull()
    );
    button(RESULT_ACTIONS.confirmClear).click();
    await vi.waitFor(() => expect(dialog().open).toBe(false));
    expect(cards()).toEqual(["1", "2", "3", "4"]);
    expect(toggle()).toBeUndefined();

    expect(document.querySelector("[data-match-list]")).toBe(list);
    expect(navigated).toEqual([]);
    expect(routed).toEqual([]);
  });

  it("takes saved matches out one by one with Falta resultado on, without loading the list", async () => {
    store.rows[2].sets = WON;
    await visitList("?dia=todos&falta=si");
    expect(cards()).toEqual(["1!", "2!"]);

    await save(1);
    expect(cards()).toEqual(["2!"]);
    expect(document.activeElement?.closest("li")?.id).toBe("partido-2");
    await save(2);
    expect(cards()).toEqual([]);
    expect(document.body.textContent).toContain(
      "No hay partidos con esos filtros."
    );
    expect(navigated).toEqual([]);
  });

  describe("loads the list again, with the notice, at the next match", () => {
    it("when a listed match has no card (someone else's result marked it)", async () => {
      store.rows[1].sets = WON;
      await visitList("?dia=todos&falta=si");
      expect(cards()).toEqual(["1!"]);
      store.rows[3].sets = WON;

      await save(1);

      expect(navigated).toEqual([
        `${LIST}?dia=todos&falta=si&partido=resultado#partido-3`,
      ]);
    });

    it("when another card's result was loaded or cleared meanwhile", async () => {
      for (const sets of [WON, null]) {
        navigated = [];
        store.rows[0].sets = null;
        store.rows[2].sets = null;
        store.rows[1].sets = sets ? null : WON;
        await visitList("?dia=todos");
        store.rows[1].sets = sets;

        await save(3);

        expect(navigated).toEqual([
          `${LIST}?dia=todos&partido=resultado#partido-4`,
        ]);
        store.rows[2].version = 1;
      }
    });

    it("when midnight changed the day the list opens on", async () => {
      // Friday: no match, so every day. Saturday: the list opens on today.
      now = new Date("2027-02-13T02:50:00Z");
      await visitList();
      expect(cards()).toHaveLength(4);
      now = new Date("2027-02-13T03:10:00Z");

      await save(1);

      expect(navigated).toEqual([
        `${LIST}?dia=2027-02-13&partido=resultado#partido-2`,
      ]);
    });
  });

  it.each([
    ["complete", (html: string) => html],
    ["cut short", (html: string) => html.replace("data-fragment-end", "")],
  ])(
    "stays on the page the user moved to when a slow save lands late (%s answer)",
    async (_, received) => {
      await visitList("?dia=2027-02-13");
      await open(1);
      const answerNow = fetch;
      let land = () => {};
      let read = false;
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const answer = await answerNow(url, init);
        const html = received(await answer.text());
        await new Promise<void>(resolve => (land = resolve));
        return {
          status: answer.status,
          redirected: false,
          text: async () => {
            read = true;
            return html;
          },
        };
      });
      for (const input of dialog().querySelectorAll<HTMLInputElement>(
        'input[name^="set1"], input[name^="set2"]'
      ))
        input.value = input.name.endsWith("a") ? "12" : "3";
      button(RESULT_ACTIONS.save).click();
      await vi.waitFor(() => expect(store.rows[0].sets).not.toBeNull());
      await back();
      visitOther(`${LIST}/nuevo`);

      land();
      await vi.waitFor(() => expect(read).toBe(true));
      await new Promise(resolve => setTimeout(resolve, 20));

      expect(navigated).toEqual([]);
      expect(location.pathname).toBe(`${LIST}/nuevo`);
    }
  );

  describe("and the router", () => {
    it("leaves the list alone on Back and on Forward to the closed dialog's entry", async () => {
      await visitList("?dia=todos");
      await open(1);
      await back();
      expect(dialog().open).toBe(false);

      history.forward();
      await new Promise(resolve => setTimeout(resolve, 50));

      expect(dialog().open).toBe(false);
      expect(routed).toEqual([]);
    });

    it("renders the list when coming back from Editar, on either of its entries", async () => {
      await visitList("?dia=todos");
      await open(1);
      visitOther(`${LIST}/1`);

      await back();
      await back();

      expect(routed).toEqual([`${LIST}?dia=todos`, `${LIST}?dia=todos`]);
      expect(history.state).not.toBeNull();
    });

    it("renders the list when Back lands on the dialog's old entry from another day", async () => {
      await visitList("?dia=todos");
      await open(1);
      visitOther(`${LIST}/1`);
      await back();
      await drawList("?dia=todos");
      routed = [];
      await visitList("?dia=2027-02-14");

      await back();

      expect(routed).toEqual([`${LIST}?dia=todos`]);
    });

    it("renders the pages after a reload with the dialog open", async () => {
      await visitList("?dia=todos");
      await open(1);
      // The reload: the same entry, a new page with the dialog closed.
      await drawList("?dia=todos");
      await back();
      expect(routed).toEqual([]);
      expect(history.state).not.toBeNull();
      visitOther(`${LIST}/nuevo`);

      await back();

      expect(routed).toEqual([`${LIST}?dia=todos`]);
    });

    it("renders the page Back lands on when it is not the list, closing the dialog", async () => {
      history.pushState({}, "", "/admin/torneos/t");
      await visitList("?dia=todos");
      await open(1);
      const open1 = dialog();

      history.go(-2);

      await vi.waitFor(() => expect(routed).toEqual(["/admin/torneos/t"]));
      expect(open1.open).toBe(false);
    });

    it("hears of every entry while it is leaving the list", async () => {
      await visitList("?dia=todos");
      await open(1);
      document.dispatchEvent(new Event("astro:before-preparation"));

      await back();

      expect(routed).toEqual([`${LIST}?dia=todos`]);
    });
  });
});
