import { describe, expect, it } from "vitest";

import {
  checkPair,
  cleanZone,
  PAIR_MESSAGES,
  pairName,
  pairProblems,
  playerLabels,
  playersChangeToConfirm,
  readConfirmedCount,
  resolvePlayer,
  resultsMoveWarning,
  selectablePlayers,
  type ExistingPair,
  type PairState,
} from "./pair-validation";

// No database: the input and the current state are plain values.

const PLAYERS = [
  { slug: "ana-diaz", name: "Ana Díaz", clubName: "Regatas" },
  { slug: "beto-paz", name: "Beto Paz" },
  { slug: "caro-sosa", name: "Caro Sosa" },
  { slug: "dani-gil", name: "Dani Gil" },
  { slug: "eva-ruiz", name: "Eva Ruiz" },
];
const CATEGORIES = [
  { id: "primera", name: "Primera" },
  { id: "tercera", name: "Tercera" },
];

const pair = (
  id: number,
  player1: string,
  player2: string,
  overrides: Partial<ExistingPair> = {}
): ExistingPair => ({
  id,
  categoryId: "tercera",
  player1,
  player2,
  zone: null,
  usedByMatches: false,
  ...overrides,
});

const state = (
  existingPairs: ExistingPair[] = [],
  editing?: ExistingPair
): PairState => ({
  players: PLAYERS,
  categories: CATEGORIES,
  existingPairs,
  editing,
});

const input = (player1: string, player2: string, categoryId = "tercera") => ({
  categoryId,
  player1,
  player2,
  zone: null,
});

describe("pairProblems", () => {
  it("accepts two different players not yet paired in the category", () => {
    expect(
      pairProblems(
        input("ana-diaz", "beto-paz"),
        state([pair(1, "caro-sosa", "dani-gil")])
      )
    ).toEqual([]);
  });

  it("refuses the same player twice", () => {
    expect(pairProblems(input("ana-diaz", "ana-diaz"), state())).toEqual([
      { field: "player2", message: PAIR_MESSAGES.samePlayer },
    ]);
  });

  it("refuses the same two players as another pair in reverse order", () => {
    expect(
      pairProblems(
        input("beto-paz", "ana-diaz"),
        state([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual([
      { field: "player1", message: PAIR_MESSAGES.pairTaken("Tercera") },
    ]);
  });

  it("refuses a player already in another pair of the category, by name", () => {
    expect(
      pairProblems(
        input("eva-ruiz", "ana-diaz"),
        state([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual([
      {
        field: "player2",
        message: PAIR_MESSAGES.playerTaken("Ana Díaz", "Tercera"),
      },
    ]);
  });

  it("accepts a player paired in another category of the tournament", () => {
    expect(
      pairProblems(
        input("ana-diaz", "eva-ruiz", "primera"),
        state([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual([]);
  });

  it.each([
    ["", PAIR_MESSAGES.categoryRequired],
    ["quinta", PAIR_MESSAGES.categoryUnknown],
  ])("refuses the category %j", (categoryId, message) => {
    expect(
      pairProblems(input("ana-diaz", "beto-paz", categoryId), state())
    ).toEqual([{ field: "categoryId", message }]);
  });

  it("refuses a player that is not in the registry", () => {
    expect(pairProblems(input("ana-diaz", "nadie"), state())).toEqual([
      { field: "player2", message: PAIR_MESSAGES.playerNotInRegistry("nadie") },
    ]);
  });

  it("words player problems without a form, for a bulk loader passing slugs", () => {
    const errors = pairProblems(input("", "nadie"), state());

    expect(errors).toEqual([
      { field: "player1", message: PAIR_MESSAGES.playerMissing(1) },
      { field: "player2", message: PAIR_MESSAGES.playerNotInRegistry("nadie") },
    ]);
    for (const { message } of errors) {
      expect(message).not.toMatch(/sugerencias|lista|elegilo/i);
    }
  });

  it.each(["AB", "a", "-", "Ñ"])("refuses the zone %j", zone => {
    expect(
      pairProblems({ ...input("ana-diaz", "beto-paz"), zone }, state())
    ).toEqual([{ field: "zone", message: PAIR_MESSAGES.zoneInvalid }]);
  });

  it.each(["A", "Z", "1"])("accepts the zone %j", zone => {
    expect(
      pairProblems({ ...input("ana-diaz", "beto-paz"), zone }, state())
    ).toEqual([]);
  });

  describe("editing", () => {
    it("keeps the pair's own players and lets one of them change", () => {
      const editing = pair(1, "ana-diaz", "beto-paz");
      expect(
        pairProblems(input("ana-diaz", "eva-ruiz"), state([editing], editing))
      ).toEqual([]);
      expect(
        pairProblems(input("beto-paz", "ana-diaz"), state([editing], editing))
      ).toEqual([]);
    });

    it("refuses a category change while a match uses the pair", () => {
      const editing = pair(1, "ana-diaz", "beto-paz", { usedByMatches: true });
      expect(
        pairProblems(
          input("ana-diaz", "beto-paz", "primera"),
          state([editing], editing)
        )
      ).toEqual([
        { field: "categoryId", message: PAIR_MESSAGES.categoryUsedByMatches },
      ]);
    });

    it("allows new players and zone on a pair used by matches", () => {
      const editing = pair(1, "ana-diaz", "beto-paz", { usedByMatches: true });
      expect(
        pairProblems(
          { ...input("ana-diaz", "eva-ruiz"), zone: "B" },
          state([editing], editing)
        )
      ).toEqual([]);
    });

    it("refuses a new zone, or none, on a pair with group results, keeping the rest", () => {
      const editing = pair(1, "ana-diaz", "beto-paz", {
        usedByMatches: true,
        zoneHasResults: true,
        zone: "A",
      });
      for (const zone of ["B", null])
        expect(
          pairProblems(
            { ...input("ana-diaz", "beto-paz"), zone },
            state([editing], editing)
          )
        ).toEqual([
          { field: "zone", message: PAIR_MESSAGES.zoneUsedByResults },
        ]);
      expect(
        pairProblems(
          { ...input("ana-diaz", "eva-ruiz"), zone: "A" },
          state([editing], editing)
        )
      ).toEqual([]);
    });

    it("allows a category change when no match uses the pair", () => {
      const editing = pair(1, "ana-diaz", "beto-paz");
      expect(
        pairProblems(
          input("ana-diaz", "beto-paz", "primera"),
          state([editing], editing)
        )
      ).toEqual([]);
    });
  });
});

describe("checkPair (typed form)", () => {
  it("resolves typed names, ignoring accents and case, and cleans the zone", () => {
    expect(
      checkPair(
        {
          categoryId: "tercera",
          player1: "  ana diaz ",
          player2: "Beto Paz",
          zone: " b ",
        },
        state()
      )
    ).toEqual({
      ok: true,
      value: {
        categoryId: "tercera",
        player1: "ana-diaz",
        player2: "beto-paz",
        zone: "B",
      },
    });
  });

  it("reports every field, one message each, in form order", () => {
    expect(
      checkPair(
        { categoryId: "", player1: "", player2: "Nadie", zone: "AB" },
        state()
      )
    ).toEqual({
      ok: false,
      errors: [
        { field: "categoryId", message: PAIR_MESSAGES.categoryRequired },
        { field: "player1", message: PAIR_MESSAGES.playerRequired(1) },
        { field: "player2", message: PAIR_MESSAGES.playerUnknown("Nadie") },
        { field: "zone", message: PAIR_MESSAGES.zoneInvalid },
      ],
    });
  });

  it("refuses an already-paired player typed by hand", () => {
    expect(
      checkPair(
        {
          categoryId: "tercera",
          player1: "Ana Díaz",
          player2: "Eva Ruiz",
          zone: "",
        },
        state([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "player1",
          message: PAIR_MESSAGES.playerTaken("Ana Díaz", "Tercera"),
        },
      ],
    });
  });
});

describe("player labels and resolution", () => {
  const twins = [
    { slug: "juan-perez", name: "Juan Pérez", clubName: "Regatas" },
    { slug: "juan-perez-2", name: "Juan Perez", clubName: "Villa Emilia" },
    { slug: "juan-perez-3", name: "Juan Pérez", clubName: "Regatas" },
    { slug: "ana-diaz", name: "Ana Díaz" },
  ];

  it("labels a shared name with the club, then the slug, so every label differs", () => {
    expect(Object.fromEntries(playerLabels(twins))).toEqual({
      "juan-perez": "Juan Pérez (juan-perez)",
      "juan-perez-2": "Juan Perez (Villa Emilia)",
      "juan-perez-3": "Juan Pérez (juan-perez-3)",
      "ana-diaz": "Ana Díaz",
    });
  });

  it("resolves a label, and refuses a shared name typed alone", () => {
    expect(resolvePlayer("Juan Perez (Villa Emilia)", twins)).toEqual({
      slug: "juan-perez-2",
    });
    expect(resolvePlayer("juan perez", twins)).toEqual({
      problem: "ambiguous",
    });
    expect(resolvePlayer("ANA DIAZ", twins)).toEqual({ slug: "ana-diaz" });
    expect(resolvePlayer("Nadie", twins)).toEqual({ problem: "unknown" });
    expect(resolvePlayer("   ", twins)).toEqual({ problem: "empty" });
  });
});

describe("selectablePlayers", () => {
  const pairs = [
    pair(1, "ana-diaz", "beto-paz"),
    pair(2, "caro-sosa", "dani-gil", { categoryId: "primera" }),
  ];

  it("does not offer a player already paired in the category", () => {
    expect(
      selectablePlayers(PLAYERS, pairs, "tercera").map(p => p.slug)
    ).toEqual(["caro-sosa", "dani-gil", "eva-ruiz"]);
  });

  it("offers them in another category", () => {
    expect(
      selectablePlayers(PLAYERS, pairs, "primera").map(p => p.slug)
    ).toEqual(["ana-diaz", "beto-paz", "eva-ruiz"]);
  });

  it("keeps the edited pair's own players", () => {
    expect(
      selectablePlayers(PLAYERS, pairs, "tercera", 1).map(p => p.slug)
    ).toEqual(PLAYERS.map(p => p.slug));
  });
});

describe("small helpers", () => {
  it("names a pair with both registry names", () => {
    expect(pairName("Ana Díaz", "Beto Paz")).toBe("Ana Díaz / Beto Paz");
  });

  it.each([
    ["", null],
    ["  ", null],
    [" a ", "A"],
    ["3", "3"],
  ])("cleans the zone %j to %j", (raw, zone) => {
    expect(cleanZone(raw)).toBe(zone);
  });
});

describe("playersChangeToConfirm (new players for a pair with results)", () => {
  const withResults = (resultCount: number) => ({
    player1: "ana-diaz",
    player2: "beto-paz",
    resultCount,
  });
  const newPlayers = { player1: "ana-diaz", player2: "eva-ruiz" };

  it("needs no confirmation when the pair has no match with a result", () => {
    expect(
      playersChangeToConfirm(withResults(0), newPlayers, undefined)
    ).toBeUndefined();
  });

  it("asks to confirm the result count when the players change", () => {
    expect(playersChangeToConfirm(withResults(3), newPlayers, undefined)).toBe(
      3
    );
  });

  it("lets the save go ahead once that count is confirmed", () => {
    expect(
      playersChangeToConfirm(withResults(3), newPlayers, 3)
    ).toBeUndefined();
  });

  it("asks again with the new count when a result was loaded since the warning", () => {
    expect(playersChangeToConfirm(withResults(4), newPlayers, 3)).toBe(4);
  });

  it("needs no confirmation when the same two players stay, in either order", () => {
    expect(
      playersChangeToConfirm(
        withResults(3),
        { player1: "beto-paz", player2: "ana-diaz" },
        undefined
      )
    ).toBeUndefined();
  });

  it.each([
    ["3", 3],
    [" 0 ", 0],
    ["", undefined],
    ["-1", undefined],
    ["2.5", undefined],
    ["tres", undefined],
  ])("reads the posted count %j as %j", (raw, count) => {
    expect(readConfirmedCount(raw)).toBe(count);
  });

  it("words the warning with the count", () => {
    expect(resultsMoveWarning(3)).toBe(
      "Esta pareja ya jugó 3 partidos con resultado. Esos resultados van a quedar a nombre de los jugadores nuevos."
    );
    expect(resultsMoveWarning(1)).toBe(
      "Esta pareja ya jugó 1 partido con resultado. Ese resultado va a quedar a nombre de los jugadores nuevos."
    );
  });
});

describe("a player in several pairs of one category (evento, issue 37)", () => {
  const evento = (existingPairs: ExistingPair[]): PairState => ({
    ...state(existingPairs),
    onePairPerPlayer: false,
  });

  it("accepts a player already in another pair of the category", () => {
    expect(
      pairProblems(
        input("ana-diaz", "eva-ruiz"),
        evento([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual([]);
  });

  it("still refuses the same two players in either order", () => {
    expect(
      pairProblems(
        input("beto-paz", "ana-diaz"),
        evento([pair(1, "ana-diaz", "beto-paz")])
      )
    ).toEqual([
      { field: "player1", message: PAIR_MESSAGES.pairTaken("Tercera") },
    ]);
  });

  it("offers every player in the selector", () => {
    const taken = [pair(1, "ana-diaz", "beto-paz")];
    expect(
      selectablePlayers(PLAYERS, taken, "tercera", undefined, false)
    ).toEqual(PLAYERS);
    expect(
      selectablePlayers(PLAYERS, taken, "tercera").map(p => p.slug)
    ).toEqual(["caro-sosa", "dani-gil", "eva-ruiz"]);
  });
});
