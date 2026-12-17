import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import TournamentStatusNotice from "../components/tournament/TournamentStatusNotice";
import {
  createD1ArchivedTournamentRepository,
  createD1TournamentAdminRepository,
} from "../data/repositories/d1";
import type { TournamentPayload } from "../data/tournament-data";
import { tournamentLiveStatusPage } from "../server/admin/tournament-live-status";
import type { Panel } from "../server/admin/tournaments";
import { tournamentDataResponse } from "../server/public/tournament-api";
import { fakeMatches } from "./fake-matches";
import { fakePairs } from "./fake-pairs";
import { createMigratedLocalD1 } from "./local-d1";

// The delay and the notice (issue 27) end to end, through the real store:
// an assigned operator saves them on the admin screen, the public JSON
// serves them, and the public notice shows them; "Borrar aviso" and
// finishing the tournament take them off.
const SLUG = "apertura-regatas-2027";
const RESET = [
  "DELETE FROM tournament_operators",
  "DELETE FROM user",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  `INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES (1, '${SLUG}', 'Apertura · Regatas', 'regatas', 'in_progress', '{"bestOf":3,"targets":[12,12,7]}')`,
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', NULL, 1, 2), (11, 1, 'tercera', NULL, 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'final', 1, '[[12,8],[12,10]]', 10, 11)",
  "INSERT INTO user (id, name, email, role) VALUES ('op-1', 'Operadora Uno', 'op1@example.com', 'user')",
  "INSERT INTO tournament_operators (tournament_id, user_id) VALUES (1, 'op-1')",
];

const operator: Panel = {
  role: "operator",
  user: {
    id: "op-1",
    name: "Operadora Uno",
    email: "op1@example.com",
    role: "user",
  },
};

describe("the delay and the notice on the public page", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const admin = () => createD1TournamentAdminRepository(proxy.env.DB);
  const sources = () => ({
    tournaments: createD1ArchivedTournamentRepository(proxy.env.DB),
  });

  /** Posts the "Demora y aviso" form as the assigned operator. */
  /** Every save happens at this instant, unless a test says otherwise. */
  const NOW = new Date("2026-12-17T18:40:00.000Z");
  const post = (form: Record<string, string>, now = NOW) =>
    tournamentLiveStatusPage({
      panel: operator,
      request: new Request(
        `https://paleta.example.com/admin/torneos/${SLUG}/demora`,
        { method: "POST", body: new URLSearchParams(form) }
      ),
      slug: SLUG,
      tournaments: admin(),
      clubs: { list: async () => [] },
      pairs: fakePairs().repository,
      matches: fakeMatches().repository,
      now,
      log: () => {},
    });

  /** What the public JSON serves. */
  const payload = async () => {
    const response = await tournamentDataResponse(sources(), SLUG);
    return {
      status: response.status,
      body: (await response.json()) as TournamentPayload,
    };
  };

  /** What the public notice shows for the served payload. */
  const publicNotice = async () => {
    const { body } = await payload();
    return body.status
      ? renderToStaticMarkup(<TournamentStatusNotice live={body.status} />)
      : "";
  };

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("serves no delay or notice, and shows nothing, while both are empty", async () => {
    await expect(payload()).resolves.toMatchObject({
      status: 200,
      body: {
        status: { delayMinutes: null, notice: null, noticeUpdatedAt: null },
      },
    });
    await expect(publicNotice()).resolves.toBe("");
  });

  it("an assigned operator sets a 20-minute delay and the public page shows it", async () => {
    await expect(post({ demora: "20", aviso: "" })).resolves.toMatchObject({
      kind: "redirect",
    });

    await expect(payload()).resolves.toMatchObject({
      body: { status: { delayMinutes: 20 } },
    });
    await expect(publicNotice()).resolves.toContain(
      "Los partidos vienen con ~20 min de demora"
    );
  });

  it("0 removes the delay from the public page", async () => {
    await post({ demora: "20", aviso: "" });
    await post({ demora: "0", aviso: "" });

    await expect(publicNotice()).resolves.toBe("");
  });

  it("shows a notice with its update time, and Borrar aviso removes it", async () => {
    await post({ demora: "", aviso: "Cancha 2 sin luz" });

    const shown = await publicNotice();
    expect(shown).toContain("Aviso (actualizado 15:40):");
    expect(shown).toContain("Cancha 2 sin luz");

    await expect(post({ accion: "borrar-aviso" })).resolves.toMatchObject({
      kind: "redirect",
    });
    await expect(payload()).resolves.toMatchObject({
      body: { status: { notice: null, noticeUpdatedAt: null } },
    });
    await expect(publicNotice()).resolves.toBe("");
  });

  it("finishing the tournament clears the delay and the notice", async () => {
    await post({ demora: "20", aviso: "Llueve" });

    await expect(admin().finish(SLUG)).resolves.toBe("finished");

    const { status, body } = await payload();
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("status");
    const stored = await proxy.env.DB.prepare(
      "SELECT delay_minutes AS delay, notice, notice_updated_at AS noticeAt FROM tournaments WHERE slug = ?"
    )
      .bind(SLUG)
      .first();
    expect(stored).toEqual({ delay: null, notice: null, noticeAt: null });
  });
});
