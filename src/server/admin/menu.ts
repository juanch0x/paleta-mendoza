import {
  can,
  type PanelRole,
  type PanelSection,
  type PanelUser,
} from "../access/permissions";
import { CLUBS_PATH } from "./clubs";
import { OPERATORS_PATH } from "./operators";
import { PLAYERS_PATH } from "./players";

// The panel's menu on /admin, built by role from the permission helper: a
// user sees only the sections `can` lets them open. Hiding an entry is
// convenience; the middleware and each handler decide.
//
// Torneos is not a menu entry yet: issue 21 adds its screen (and the entry,
// for both roles). Until then /admin shows the operator their (empty) list
// of tournaments itself.

export type MenuItem = { section: PanelSection; label: string; href: string };

const MENU: readonly MenuItem[] = [
  { section: "clubs", label: "Clubes", href: CLUBS_PATH },
  { section: "players", label: "Jugadores", href: PLAYERS_PATH },
  { section: "operators", label: "Operadores", href: OPERATORS_PATH },
];

/** The menu entries `user` may open, in menu order. */
export function panelMenu(user: PanelUser): MenuItem[] {
  return MENU.filter(
    item => can(user, { type: "open-section", section: item.section }).allowed
  );
}

export const NO_TOURNAMENTS_COPY = "Todavía no tenés torneos asignados.";

/**
 * What /admin shows: the role's menu, and for an operator their Torneos
 * block (`tournaments`; `null` for the admin until issue 21). Until issue 26
 * an operator has no tournaments, so the block only carries its empty copy.
 */
export type PanelHome = {
  menu: MenuItem[];
  tournaments: { emptyCopy: string } | null;
};

export function panelHome(user: PanelUser, role: PanelRole): PanelHome {
  return {
    menu: panelMenu(user),
    tournaments:
      role === "operator" &&
      can(user, { type: "open-section", section: "tournaments" }).allowed
        ? { emptyCopy: NO_TOURNAMENTS_COPY }
        : null,
  };
}
