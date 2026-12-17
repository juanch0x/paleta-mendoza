import { describe, expect, it } from "vitest";

import {
  fetchLiveTournament,
  LIVE_TOURNAMENT_PATH,
  liveTournamentOf,
  tournamentPagePath,
} from "./live-tournament";

const villaEmilia = {
  slug: "apertura-villa-emilia-2027",
  nombre: "Apertura · Villa Emilia",
};

const answer =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

describe("liveTournamentOf", () => {
  it("reads the tournament in progress, or null when there is none", () => {
    expect(liveTournamentOf({ tournament: villaEmilia })).toEqual(villaEmilia);
    expect(liveTournamentOf({ tournament: null })).toBeNull();
  });

  it("refuses a body the endpoint does not send", () => {
    expect(liveTournamentOf(null)).toBeUndefined();
    expect(liveTournamentOf({})).toBeUndefined();
    expect(liveTournamentOf({ tournament: { slug: "x" } })).toBeUndefined();
    expect(liveTournamentOf({ error: "unavailable" })).toBeUndefined();
  });
});

describe("fetchLiveTournament", () => {
  it("asks the live-dot endpoint for the tournament in progress", async () => {
    const urls: string[] = [];

    const found = await fetchLiveTournament(async url => {
      urls.push(url);
      return answer({ tournament: villaEmilia })();
    });

    expect(found).toEqual({ kind: "ok", tournament: villaEmilia });
    expect(urls).toEqual([LIVE_TOURNAMENT_PATH]);
  });

  it("answers null when none is in progress", async () => {
    expect(await fetchLiveTournament(answer({ tournament: null }))).toEqual({
      kind: "ok",
      tournament: null,
    });
  });

  it("tells a failure apart from none in progress: server, network or body", async () => {
    const failed = { kind: "failed" };
    expect(
      await fetchLiveTournament(answer({ error: "unavailable" }, 500))
    ).toEqual(failed);
    expect(
      await fetchLiveTournament(async () => {
        throw new TypeError("Failed to fetch");
      })
    ).toEqual(failed);
    expect(await fetchLiveTournament(answer("not json"))).toEqual(failed);
    expect(await fetchLiveTournament(answer({ tournament: 1 }))).toEqual(
      failed
    );
  });
});

describe("tournamentPagePath", () => {
  it("is the public page of the tournament, with a trailing slash", () => {
    expect(tournamentPagePath("apertura-villa-emilia-2027")).toBe(
      "/torneos/apertura-villa-emilia-2027/"
    );
  });
});
