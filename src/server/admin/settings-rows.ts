import type { TournamentKind } from "../../domain/tournament-kind";
import {
  buttonState,
  can,
  tournamentLock,
  type Permission,
  type TournamentAction,
  type TournamentFacts,
} from "../access/permissions";
import { rowEdit, type EditableRowModel } from "./editable-row";
import type { Panel } from "./tournaments";

// The rows of a settings card (label, value, "Editar" enabled or disabled
// with its reason), for either kind of tournament (phase 5, "reuse by
// parameterizing, don't fork"). The federation tournament screen, the
// evento screen and an evento category's screen build their rows here, so
// the operators and pairs screens of issues 37 to 39 do too. Pure.

/** The panel user's permission for an action on a tournament of `kind`. */
export function kindPermission(
  kind: TournamentKind,
  panel: Panel | undefined,
  action: TournamentAction,
  record?: TournamentFacts
): Permission {
  if (!panel) return { allowed: false, kind: "never", reason: "" };
  return can(panel.user, action, {
    kind,
    ...(record && {
      tournament: {
        status: record.status,
        hasResults: record.hasResults,
        operatorIds: record.operatorIds,
      },
    }),
  });
}

/** A row before its "Editar" is decided. */
export type SettingsRowSpec = Omit<EditableRowModel, "edit"> & {
  /** What "Editar" does, with its page; a row without one is read only. */
  edit?: { action: TournamentAction; href: string };
};

/**
 * How a limit on the whole record shows: `record` (the federation rule)
 * once at the top, with no "Editar" on any row; `row`, each row's "Editar"
 * disabled with its own reason (an evento category, issue 36).
 */
export type SettingsLock = "record" | "row";

/** The rows of a settings card, by the button rule (./editable-row.ts). */
export function settingsRows(
  kind: TournamentKind,
  panel: Panel | undefined,
  record: TournamentFacts,
  specs: readonly SettingsRowSpec[],
  lock: SettingsLock = "record"
): EditableRowModel[] {
  const locked =
    lock === "record" && tournamentLock(record, kind) !== undefined;
  return specs.map(({ edit, ...row }) => ({
    ...row,
    edit: edit
      ? rowEdit(
          buttonState(kindPermission(kind, panel, edit.action, record)),
          edit.href,
          locked
        )
      : { kind: "none" },
  }));
}
