import {
  createD1CategoryRepository,
  createD1ClubAdminRepository,
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
  createD1PlayerAdminRepository,
  createD1TournamentAdminRepository,
} from "../../data/repositories/d1";
import { createD1EventoAdminRepository } from "../../data/repositories/d1-eventos";
import type {
  CategoryRepository,
  ClubAdminRepository,
  EventoAdminRepository,
  MatchAdminRepository,
  PairAdminRepository,
  PlayerAdminRepository,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { operatorAccounts, type OperatorAccounts } from "./operator-accounts";

/**
 * The Worker's `DB` binding. Imported lazily, as in src/middleware.ts:
 * prerendering runs in Node, where `cloudflare:workers` does not exist.
 */
async function database(): Promise<D1Database> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB: D1Database }).DB;
}

/**
 * The operator accounts as the admin who sent `request` may manage them, on
 * the request's origin; `undefined` while the login is not configured.
 * Better Auth is loaded only here, when an operators page needs it.
 */
export async function operatorAccountsFor(
  request: Request
): Promise<OperatorAccounts | undefined> {
  const { authForRequest } = await import("../auth/worker");
  const service = await authForRequest(new URL(request.url));
  return service && operatorAccounts(service, request.headers);
}

/** The clubs repository on the Worker's `DB` binding. */
export async function clubAdminRepository(): Promise<ClubAdminRepository> {
  return createD1ClubAdminRepository(await database());
}

/** The players repository on the Worker's `DB` binding. */
export async function playerAdminRepository(): Promise<PlayerAdminRepository> {
  return createD1PlayerAdminRepository(await database());
}

/** The official categories on the Worker's `DB` binding. */
export async function categoryRepository(): Promise<CategoryRepository> {
  return createD1CategoryRepository(await database());
}

/** The federation tournaments as the admin edits them, on the `DB` binding. */
export async function tournamentAdminRepository(): Promise<TournamentAdminRepository> {
  return createD1TournamentAdminRepository(await database());
}

/** The pairs of the federation tournaments, on the `DB` binding. */
export async function pairAdminRepository(): Promise<PairAdminRepository> {
  return createD1PairAdminRepository(await database());
}

/** The matches of the federation tournaments, on the `DB` binding. */
export async function matchAdminRepository(): Promise<MatchAdminRepository> {
  return createD1MatchAdminRepository(await database());
}

/** The eventos as the admin edits them (issue 36), on the `DB` binding. */
export async function eventoAdminRepository(): Promise<EventoAdminRepository> {
  return createD1EventoAdminRepository(await database());
}

/** The pairs of the eventos (issue 37), on the `DB` binding. */
export async function eventoPairAdminRepository(): Promise<PairAdminRepository> {
  return createD1PairAdminRepository(await database(), "evento");
}

/** The matches of the eventos (issue 37), on the `DB` binding. */
export async function eventoMatchAdminRepository(): Promise<MatchAdminRepository> {
  return createD1MatchAdminRepository(await database(), undefined, "evento");
}
