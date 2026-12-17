import { tournamentLock } from "../access/permissions";
import type { EditableRowModel } from "./editable-row";
import { backwardActions, type LifecycleButton } from "./tournament-lifecycle";
import {
  loadTournament,
  operatorsRow,
  permissionFor,
  tournamentPath,
  tournamentSettingsRows,
  type OperatorsRow,
  type PageResult,
  type TournamentPageOptions,
} from "./tournaments";

// A tournament's configuration screen, `/admin/torneos/<slug>/configuracion`:
// the settings that are rarely touched, off the tournament screen, which
// links here with a quiet "Configurar" next to its title. The rows: "Nombre
// y club" and "Puntuación" (each with "Editar", by the refined button rule,
// ./editable-row.ts), "Operadores" with the count (a link to the operators
// screen) and, last and quiet, a step back such as "Pasar a borrador". The
// edit pages and the status change still land on the tournament screen
// with their notice. Admin only: an operator gets 403 before anything is
// read. Only reads the tournament: the operators' count comes from its
// ids, and a step back needs no count.

/** The configuration screen of a tournament. */
export const tournamentSettingsPath = (slug: string) =>
  `${tournamentPath(slug)}/configuracion`;

/** What the configuration screen draws. */
export type TournamentSettingsView =
  | {
      /** The tournament's name, for the back link. */
      tournamentName: string;
      /** A limit on the whole tournament, shown once at the top. */
      lockNotice?: string;
      /** "Nombre y club" and "Puntuación". */
      rows: EditableRowModel[];
      /** The "Operadores" row: the count and a link while it may change. */
      operators?: OperatorsRow;
      /** A step back (to draft), enabled or disabled with its reason. */
      quiet: LifecycleButton[];
    }
  | { failure: "load" };

/**
 * `GET /admin/torneos/<slug>/configuracion`. The admin only: the same
 * check as editing the name and club, by role, before the tournament is
 * read (an operator never may). Then the tournament's 404 or 503.
 */
export async function tournamentSettingsPage(
  options: TournamentPageOptions
): Promise<PageResult<TournamentSettingsView>> {
  const { panel } = options;
  const role = permissionFor(panel, { type: "edit-tournament-details" });
  if (!role.allowed && role.kind === "never") return { kind: "forbidden" };

  const loaded = await loadTournament(options, "configuration (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;
  const lockNotice = tournamentLock(tournament);
  const operators = operatorsRow(panel, tournament);

  return {
    kind: "render",
    status: 200,
    view: {
      tournamentName: tournament.name,
      ...(lockNotice && { lockNotice }),
      rows: tournamentSettingsRows(panel, tournament),
      ...(operators && { operators }),
      quiet: backwardActions(panel, tournament),
    },
  };
}
