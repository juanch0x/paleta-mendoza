import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import type { TournamentKind } from "../../domain/tournament-kind";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1TournamentAdminRepository } from "./d1";
import { createD1EventoAdminRepository } from "./d1-eventos";
import type { OperatorAssignments, TournamentListEntry } from "./types";

// The operators of both kinds of tournament (issue 26 for the federation,
// issue 38 for eventos), run on a local D1: the same statements on
// `tournament_operators` and on `unofficial_tournament_operators`. Each kind
// has the same three tournaments with the same slugs: "borrador" (draft),
// "en-juego" (in progress) and "viejo" (finished). "borrador" is the newer
// of the two open ones (id 2 against 1) and sorts first by slug, so the
// list in id order, newest first, can't pass by sorting slugs backwards
// (with "en-juego" as the newer one, it could).
// Nobody is assigned to anything at the start, so every assignment below
// is the test's own.

const RESET = [
  "DELETE FROM tournament_operators",
  "DELETE FROM unofficial_tournament_operators",
  "DELETE FROM unofficial_matches",
  "DELETE FROM unofficial_pairs",
  "DELETE FROM unofficial_categories",
  "DELETE FROM unofficial_tournaments",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM user",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')",
  "INSERT INTO user (id, name, email, role) VALUES " +
    "('op-1', 'Operadora Uno', 'op1@example.com', 'user'), " +
    "('op-2', 'Operador Dos', 'op2@example.com', 'user')",
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES " +
    "(1, 'en-juego', 'En juego', 'regatas', 'in_progress', '{\"bestOf\":1,\"targets\":[21]}'), " +
    "(2, 'borrador', 'Borrador', 'regatas', 'draft', '{\"bestOf\":1,\"targets\":[21]}'), " +
    "(3, 'viejo', 'Viejo', 'regatas', 'finished', '{\"bestOf\":1,\"targets\":[21]}')",
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'en-juego', 'En juego', 'regatas', 'in_progress'), " +
    "(2, 'borrador', 'Borrador', 'regatas', 'draft'), " +
    "(3, 'viejo', 'Viejo', 'regatas', 'finished')",
];

const KINDS: readonly TournamentKind[] = ["federation", "evento"];

describe("D1 operator assignments, on both kinds", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  /** The repository of one kind: its assignments and its `get`. */
  const repositoryOf = (
    kind: TournamentKind
  ): OperatorAssignments & {
    get(slug: string): Promise<{ operatorIds: string[] } | undefined>;
  } =>
    kind === "federation"
      ? createD1TournamentAdminRepository(proxy.env.DB)
      : createD1EventoAdminRepository(proxy.env.DB);

  const otherKind = (kind: TournamentKind): TournamentKind =>
    kind === "federation" ? "evento" : "federation";

  const operatorsOf = async (kind: TournamentKind, slug: string) =>
    ((await repositoryOf(kind).get(slug))?.operatorIds ?? []).sort();

  const slugs = (list: TournamentListEntry[]) => list.map(t => t.slug);

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  describe.each(KINDS)("%s", kind => {
    it("assigns two operators and removes one, read back in the tournament", async () => {
      const repository = repositoryOf(kind);

      await expect(
        repository.assignOperator({ slug: "borrador", userId: "op-1" })
      ).resolves.toBe("assigned");
      await expect(
        repository.assignOperator({ slug: "borrador", userId: "op-2" })
      ).resolves.toBe("assigned");
      expect(await operatorsOf(kind, "borrador")).toEqual(["op-1", "op-2"]);

      await expect(
        repository.removeOperator({ slug: "borrador", userId: "op-1" })
      ).resolves.toBe("removed");
      expect(await operatorsOf(kind, "borrador")).toEqual(["op-2"]);
    });

    it("never writes a second row for the same operator", async () => {
      const repository = repositoryOf(kind);
      await repository.assignOperator({ slug: "en-juego", userId: "op-1" });

      await expect(
        repository.assignOperator({ slug: "en-juego", userId: "op-1" })
      ).resolves.toBe("not-assigned");
      expect(await operatorsOf(kind, "en-juego")).toEqual(["op-1"]);
    });

    it("assigns and removes nothing once the tournament is finished", async () => {
      const repository = repositoryOf(kind);
      const table =
        kind === "federation"
          ? "tournament_operators"
          : "unofficial_tournament_operators";
      await proxy.env.DB.prepare(
        `INSERT INTO ${table} (tournament_id, user_id) VALUES (3, 'op-1')`
      ).run();

      await expect(
        repository.assignOperator({ slug: "viejo", userId: "op-2" })
      ).resolves.toBe("not-assigned");
      await expect(
        repository.removeOperator({ slug: "viejo", userId: "op-1" })
      ).resolves.toBe("not-removed");
      // The row stays, for history.
      expect(await operatorsOf(kind, "viejo")).toEqual(["op-1"]);
    });

    it("refuses an unknown account and an unknown slug, writing nothing", async () => {
      const repository = repositoryOf(kind);

      await expect(
        repository.assignOperator({ slug: "borrador", userId: "nadie" })
      ).resolves.toBe("unknown-operator");
      await expect(
        repository.assignOperator({ slug: "no-existe", userId: "op-1" })
      ).resolves.toBe("not-assigned");
      await expect(
        repository.removeOperator({ slug: "borrador", userId: "op-1" })
      ).resolves.toBe("not-removed");
      expect(await operatorsOf(kind, "borrador")).toEqual([]);
    });

    it("lists an operator's own tournaments in draft or in progress, newest first, never a finished one", async () => {
      const repository = repositoryOf(kind);
      for (const slug of ["borrador", "en-juego"]) {
        await repository.assignOperator({ slug, userId: "op-1" });
      }
      await proxy.env.DB.prepare(
        `INSERT INTO ${
          kind === "federation"
            ? "tournament_operators"
            : "unofficial_tournament_operators"
        } (tournament_id, user_id) VALUES (3, 'op-1')`
      ).run();
      await proxy.env.DB.prepare(
        `UPDATE ${
          kind === "federation" ? "tournaments" : "unofficial_tournaments"
        } SET delay_minutes = 20, notice = 'Sin luz' WHERE slug = 'en-juego'`
      ).run();

      expect(await repository.listAssignedTo("op-1")).toEqual([
        {
          slug: "borrador",
          name: "Borrador",
          clubId: "regatas",
          clubName: "Regatas",
          status: "draft",
          delayMinutes: null,
          notice: null,
        },
        {
          slug: "en-juego",
          name: "En juego",
          clubId: "regatas",
          clubName: "Regatas",
          status: "in_progress",
          delayMinutes: 20,
          notice: "Sin luz",
        },
      ]);
      expect(await repository.listAssignedTo("op-2")).toEqual([]);
    });

    it("grants nothing on the other kind's tournament of the same slug", async () => {
      await repositoryOf(kind).assignOperator({
        slug: "borrador",
        userId: "op-1",
      });
      const other = repositoryOf(otherKind(kind));

      expect(await operatorsOf(otherKind(kind), "borrador")).toEqual([]);
      expect(slugs(await other.listAssignedTo("op-1"))).toEqual([]);
      // Nor can the other kind remove it.
      await expect(
        other.removeOperator({ slug: "borrador", userId: "op-1" })
      ).resolves.toBe("not-removed");
      expect(await operatorsOf(kind, "borrador")).toEqual(["op-1"]);
    });
  });

  it("lets one operator be assigned to a torneo and an evento at once", async () => {
    await repositoryOf("federation").assignOperator({
      slug: "borrador",
      userId: "op-1",
    });
    await repositoryOf("evento").assignOperator({
      slug: "en-juego",
      userId: "op-1",
    });

    expect(
      slugs(await repositoryOf("federation").listAssignedTo("op-1"))
    ).toEqual(["borrador"]);
    expect(slugs(await repositoryOf("evento").listAssignedTo("op-1"))).toEqual([
      "en-juego",
    ]);
  });
});
