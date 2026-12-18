import { describe, expect, it } from "vitest";

import {
  createTournamentLoader,
  fetchTournamentData,
  isTournamentData,
  tournamentDataOf,
  tournamentDataPath,
  type TournamentLoadState,
} from "./tournament-data";

const pareja = {
  id: "1",
  categoria: "Primera",
  zona: "A",
  nombre: "Ana Díaz / Beto Paz",
};
const data = {
  parejas: [pareja],
  partidos: [
    {
      id: "1",
      categoria: "Primera",
      fase: "grupo",
      sets: [[6, 3]],
      a: { tipo: "pareja", pareja },
      b: { tipo: "label", label: "A definir" },
    },
  ],
};
const answer =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

/** A fetch whose answer the test releases when it wants. */
function deferredFetch() {
  const pending: ((response: Response) => void)[] = [];
  const fetcher = () =>
    new Promise<Response>(resolve => {
      pending.push(resolve);
    });
  const settle = (index: number, body: unknown, status = 200) =>
    pending[index](new Response(JSON.stringify(body), { status }));
  return { fetcher, settle };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe("tournamentDataPath", () => {
  it("points at the tournament data endpoint", () => {
    expect(tournamentDataPath("clausura-regatas-2026")).toBe(
      "/api/torneos/clausura-regatas-2026.json"
    );
  });
});

describe("tournamentDataOf", () => {
  it("keeps only the pairs and matches", () => {
    expect(
      tournamentDataOf({ parejas: [], partidos: [], nombre: "x" } as never)
    ).toEqual({ parejas: [], partidos: [] });
  });

  it("adds the delay and notice of a tournament in progress", () => {
    const liveStatus = {
      delayMinutes: 20,
      notice: "Cancha 2 sin luz",
      noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
    };

    expect(tournamentDataOf({ parejas: [], partidos: [], liveStatus })).toEqual(
      { parejas: [], partidos: [], status: liveStatus }
    );
  });
});

describe("isTournamentData", () => {
  it("accepts pairs and matches in the island's shape", () => {
    expect(isTournamentData(data)).toBe(true);
  });

  it("accepts the delay and notice, each null when there is none", () => {
    expect(
      isTournamentData({
        ...data,
        status: {
          delayMinutes: 20,
          notice: "Llueve",
          noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
        },
      })
    ).toBe(true);
    expect(
      isTournamentData({
        ...data,
        status: { delayMinutes: null, notice: null, noticeUpdatedAt: null },
      })
    ).toBe(true);
  });

  it.each([
    ["no matches", { parejas: [] }],
    ["a pair without a name", { parejas: [{ id: "1" }], partidos: [] }],
    [
      "a match without sides",
      { parejas: [], partidos: [{ ...data.partidos[0], a: undefined }] },
    ],
    [
      "a match without sets",
      { parejas: [], partidos: [{ ...data.partidos[0], sets: "6-3" }] },
    ],
    ["null", null],
    [
      "a delay as text",
      {
        ...data,
        status: { delayMinutes: "20", notice: null, noticeUpdatedAt: null },
      },
    ],
    ["a status that is not an object", { ...data, status: "demora" }],
  ])("rejects %s", (_, payload) => {
    expect(isTournamentData(payload)).toBe(false);
  });
});

describe("fetchTournamentData", () => {
  it("returns the pairs and matches of a 200 answer", async () => {
    expect(await fetchTournamentData("/x.json", answer(data))).toEqual({
      kind: "ready",
      tournament: data,
    });
  });

  it("reports a 404 as a tournament that is gone, not a failure", async () => {
    expect(
      await fetchTournamentData("/x.json", answer({ error: "not-found" }, 404))
    ).toEqual({ kind: "gone" });
  });

  it("reports a 500 as a failure", async () => {
    expect(
      await fetchTournamentData(
        "/x.json",
        answer({ error: "unavailable" }, 500)
      )
    ).toEqual({ kind: "failed" });
  });

  it("reports a malformed payload as a failure", async () => {
    expect(
      await fetchTournamentData("/x.json", answer({ parejas: [] }))
    ).toEqual({ kind: "failed" });
    expect(
      await fetchTournamentData(
        "/x.json",
        async () => new Response("<html>", { status: 200 })
      )
    ).toEqual({ kind: "failed" });
  });

  it("reports a network failure as a failure", async () => {
    expect(
      await fetchTournamentData("/x.json", async () => {
        throw new TypeError("Failed to fetch");
      })
    ).toEqual({ kind: "failed" });
  });
});

describe("createTournamentLoader", () => {
  it("goes from failed to ready through a retry", async () => {
    const { fetcher, settle } = deferredFetch();
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      fetcher
    );

    loader.load();
    settle(0, { error: "unavailable" }, 500);
    await flush();
    loader.load();
    settle(1, data);
    await flush();

    expect(states).toEqual([
      { status: "loading" },
      { status: "failed" },
      { status: "loading" },
      { status: "ready", tournament: data },
    ]);
  });

  it("goes to gone on a 404", async () => {
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      answer({ error: "not-found" }, 404)
    );

    loader.load();
    await flush();

    expect(states).toEqual([{ status: "loading" }, { status: "gone" }]);
  });

  it("ignores a late answer to an earlier request after a retry", async () => {
    const { fetcher, settle } = deferredFetch();
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      fetcher
    );

    loader.load();
    loader.load();
    settle(1, data);
    await flush();
    settle(0, { error: "unavailable" }, 500);
    await flush();

    expect(states).toEqual([
      { status: "loading" },
      { status: "loading" },
      { status: "ready", tournament: data },
    ]);
  });

  it("ignores an answer that arrives after it is disposed", async () => {
    const { fetcher, settle } = deferredFetch();
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      fetcher
    );

    loader.load();
    loader.dispose();
    settle(0, data);
    await flush();
    loader.load();

    expect(states).toEqual([{ status: "loading" }]);
  });

  it("refreshes without a loading state, and a failed refresh reports nothing", async () => {
    const { fetcher, settle } = deferredFetch();
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      fetcher
    );

    loader.load();
    settle(0, data);
    await flush();
    const failed = loader.refresh();
    settle(1, { error: "unavailable" }, 500);
    expect(await failed).toBe("failed");
    const ready = loader.refresh();
    settle(2, data);
    expect(await ready).toBe("ready");

    expect(states).toEqual([
      { status: "loading" },
      { status: "ready", tournament: data },
      { status: "ready", tournament: data },
    ]);
  });

  it("reports gone when a refresh answers 404 (back to draft)", async () => {
    const { fetcher, settle } = deferredFetch();
    const states: TournamentLoadState[] = [];
    const loader = createTournamentLoader(
      "/x.json",
      s => states.push(s),
      fetcher
    );

    loader.load();
    settle(0, data);
    await flush();
    loader.refresh();
    settle(1, { error: "not-found" }, 404);
    await flush();

    expect(states.at(-1)).toEqual({ status: "gone" });
  });
});
