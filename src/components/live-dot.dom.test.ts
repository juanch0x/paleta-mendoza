// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadLiveDot } from "./live-dot";

// The header's live marks as `Header.astro` renders them: hidden until the
// browser learns a tournament is in progress.
const HEADER = `
  <a id="active-tournament-shortcut" data-live-tournament-link hidden
     href="/torneos/" aria-label="Ver torneo en curso" title="Ver torneo en curso"></a>
  <a href="/torneos/">Torneos <span data-live-tournament-dot hidden></span></a>
`;

let header: HTMLElement;

beforeEach(() => {
  header = document.createElement("header");
  header.innerHTML = HEADER;
  document.body.appendChild(header);
});

afterEach(() => {
  header.remove();
});

const answer = (body: unknown, status = 200) =>
  vi.fn<(url: string) => Promise<Response>>(
    async () => new Response(JSON.stringify(body), { status })
  );

const link = () =>
  header.querySelector<HTMLAnchorElement>("[data-live-tournament-link]")!;
const dot = () =>
  header.querySelector<HTMLElement>("[data-live-tournament-dot]")!;

describe("the header live dot", () => {
  it("turns on and links to the tournament in progress", async () => {
    const fetcher = answer({
      tournament: {
        slug: "apertura-villa-emilia-2027",
        nombre: "Apertura · Villa Emilia",
      },
    });

    await loadLiveDot(header, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/torneo-en-juego.json");
    expect(link().hidden).toBe(false);
    expect(dot().hidden).toBe(false);
    expect(link().getAttribute("href")).toBe(
      "/torneos/apertura-villa-emilia-2027/"
    );
    expect(link().getAttribute("aria-label")).toBe(
      "Ver torneo en curso: Apertura · Villa Emilia"
    );
  });

  it("stays off when no tournament is in progress", async () => {
    await loadLiveDot(header, answer({ tournament: null }));

    expect(link().hidden).toBe(true);
    expect(dot().hidden).toBe(true);
  });

  it("stays off when the endpoint fails", async () => {
    await loadLiveDot(header, answer({ error: "unavailable" }, 500));

    expect(link().hidden).toBe(true);
    expect(dot().hidden).toBe(true);
  });

  it("turns off once the tournament is finished or back in draft", async () => {
    await loadLiveDot(
      header,
      answer({ tournament: { slug: "a", nombre: "A" } })
    );
    await loadLiveDot(header, answer({ tournament: null }));

    expect(link().hidden).toBe(true);
    expect(dot().hidden).toBe(true);
  });

  it("keeps the last answer on the next page while it asks again", async () => {
    await loadLiveDot(
      header,
      answer({ tournament: { slug: "a", nombre: "A" } })
    );
    // A view transition swaps in a new header, with the marks hidden.
    header.innerHTML = HEADER;
    let shownWhileAsking: boolean | undefined;

    await loadLiveDot(header, async () => {
      shownWhileAsking = !dot().hidden;
      return new Response(JSON.stringify({ tournament: null }));
    });

    expect(shownWhileAsking).toBe(true);
    expect(dot().hidden).toBe(true);
  });
});
