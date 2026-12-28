// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  initLiveDot,
  LIVE_DOT_ATTRIBUTE,
  LIVE_DOT_REUSE_MS,
  LIVE_DOT_STORAGE_KEY,
  LIVE_LINK_ATTRIBUTE,
  loadLiveDot,
  resetLiveDotForTests,
} from "./live-dot";

// The header's live dot (issue 28) in the browser. The marks below are the
// ones `Header.astro` renders: the first test checks the header still uses
// the attributes this script queries.
const HEADER = `
  <a id="active-tournament-shortcut" ${LIVE_LINK_ATTRIBUTE} hidden
     href="/torneos/" aria-label="Ver torneo en curso" title="Ver torneo en curso"></a>
  <a href="/torneos/">Torneos <span ${LIVE_DOT_ATTRIBUTE} hidden></span></a>
`;

const villaEmilia = {
  slug: "apertura-villa-emilia-2027",
  nombre: "Apertura · Villa Emilia",
};

let header: HTMLElement;
let clock = 0;
const now = () => clock;

beforeEach(() => {
  resetLiveDotForTests();
  sessionStorage.clear();
  clock = 1_000_000;
  header = document.createElement("header");
  header.innerHTML = HEADER;
  document.body.appendChild(header);
});

afterEach(() => {
  header.remove();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
/** A fetcher that answers `bodies` in turn (the last one repeats). */
const answers = (...bodies: (() => Response | Promise<Response>)[]) => {
  let call = 0;
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => bodies[Math.min(call++, bodies.length - 1)]()
  );
};
const on = () => json({ tournament: villaEmilia });
const off = () => json({ tournament: null });
const failing = () => json({ error: "unavailable" }, 500);

const load = (
  fetcher: (url: string, init?: RequestInit) => Promise<Response>
) => loadLiveDot(header, { fetcher, now });

const link = () =>
  header.querySelector<HTMLAnchorElement>(`[${LIVE_LINK_ATTRIBUTE}]`)!;
const dot = () => header.querySelector<HTMLElement>(`[${LIVE_DOT_ATTRIBUTE}]`)!;
const isOn = () => !link().hidden && !dot().hidden;
const isOff = () => link().hidden && dot().hidden;

describe("the header live dot", () => {
  it("Header.astro renders both marks hidden, with the attributes it queries", () => {
    const source = readFileSync("src/components/Header.astro", "utf8");

    expect(source).toMatch(new RegExp(`${LIVE_LINK_ATTRIBUTE}\\s+hidden`));
    expect(source).toMatch(new RegExp(`${LIVE_DOT_ATTRIBUTE}\\s+hidden`));
    expect(source).toContain("initLiveDot(document);");
  });

  it("turns on and links to the tournament in progress", async () => {
    const fetcher = answers(on);

    await load(fetcher);

    expect(fetcher).toHaveBeenCalledWith(
      "/api/torneo-en-juego.json",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(isOn()).toBe(true);
    expect(link().getAttribute("href")).toBe(
      "/torneos/apertura-villa-emilia-2027/"
    );
    expect(link().getAttribute("aria-label")).toBe(
      "Ver torneo en curso: Apertura · Villa Emilia"
    );
  });

  it("stays off when no tournament is in progress", async () => {
    await load(answers(off));

    expect(isOff()).toBe(true);
  });

  it("stays off when the first request fails", async () => {
    await load(answers(failing));

    expect(isOff()).toBe(true);
  });

  it("keeps the last answer when a later request fails: on, 500, still on", async () => {
    const fetcher = answers(
      on,
      failing,
      () => Promise.reject(new TypeError("offline")),
      () => json({ tournament: "malformed" })
    );
    await load(fetcher);

    for (let i = 0; i < 3; i += 1) {
      clock += LIVE_DOT_REUSE_MS;
      await load(fetcher);
      expect(isOn()).toBe(true);
    }
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("turns off once the tournament is finished or back in draft", async () => {
    const fetcher = answers(on, off);
    await load(fetcher);

    clock += LIVE_DOT_REUSE_MS;
    await load(fetcher);

    expect(isOff()).toBe(true);
  });

  it("never lets an older, slower answer overwrite a newer one", async () => {
    let answerOlder: (response: Response) => void = () => {};
    const fetcher = answers(
      () => new Promise<Response>(resolve => (answerOlder = resolve)),
      off
    );

    const older = load(fetcher);
    await load(fetcher);
    answerOlder(on());
    await older;

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(isOff()).toBe(true);
  });

  it("asks once for two pages within a minute, and again after it", async () => {
    const fetcher = answers(on);

    await load(fetcher);
    clock += LIVE_DOT_REUSE_MS - 1;
    header.innerHTML = HEADER; // the next page's header
    await load(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(isOn()).toBe(true);

    clock += 1;
    await load(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("reuses the answer of another page of the same tab (session storage)", async () => {
    await load(answers(on));
    resetLiveDotForTests(); // a full page load: no memory, same tab storage
    header.innerHTML = HEADER;
    const fetcher = answers(off);

    await load(fetcher);

    expect(fetcher).not.toHaveBeenCalled();
    expect(isOn()).toBe(true);
  });

  it("works without session storage", async () => {
    const fetcher = answers(on);

    await loadLiveDot(header, { fetcher, now, storage: null });
    await loadLiveDot(header, { fetcher, now, storage: null });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(isOn()).toBe(true);
  });

  it("shows an older good answer when the newer request fails", async () => {
    let answerOlder: (response: Response) => void = () => {};
    let failNewer: (response: Response) => void = () => {};
    const fetcher = answers(
      () => new Promise<Response>(resolve => (answerOlder = resolve)),
      () => new Promise<Response>(resolve => (failNewer = resolve))
    );

    const older = load(fetcher); // no answer stored yet
    const newer = load(fetcher); // the next page, while the first one waits
    answerOlder(on());
    await older;
    failNewer(failing());
    await newer;

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(isOn()).toBe(true);
  });

  it("ignores a stored answer that is not a tournament", async () => {
    sessionStorage.setItem(
      LIVE_DOT_STORAGE_KEY,
      JSON.stringify({ at: clock, tournament: {} })
    );
    const fetcher = answers(off);

    await load(fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(isOff()).toBe(true);
    expect(link().getAttribute("href")).toBe("/torneos/");
  });

  it("asks again when the stored answer's time is in the future", async () => {
    sessionStorage.setItem(
      LIVE_DOT_STORAGE_KEY,
      JSON.stringify({ at: clock + 10 * 60_000, tournament: null })
    );
    const fetcher = answers(on);

    await load(fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(isOn()).toBe(true);
  });

  it("counts a request with no answer in 15 seconds as failed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await load(answers(on));
      clock += LIVE_DOT_REUSE_MS;
      const hung = answers(() => new Promise<Response>(() => {}));

      const pending = load(hung);
      await vi.advanceTimersByTimeAsync(15_000);
      await pending;

      expect(isOn()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("initLiveDot", () => {
  it("listens to astro:page-load once, however often it is called", async () => {
    const doc = document.implementation.createHTMLDocument("page");
    doc.body.innerHTML = HEADER;
    const fetcher = answers(on);
    const pageLoad = async () => {
      doc.dispatchEvent(new Event("astro:page-load"));
      await vi.waitFor(() =>
        expect(
          doc.querySelector<HTMLElement>(`[${LIVE_DOT_ATTRIBUTE}]`)!.hidden
        ).toBe(false)
      );
    };

    initLiveDot(doc, { fetcher, now });
    initLiveDot(doc, { fetcher, now });
    await pageLoad();
    await pageLoad();
    expect(fetcher).toHaveBeenCalledTimes(1);

    clock += LIVE_DOT_REUSE_MS;
    await pageLoad();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
