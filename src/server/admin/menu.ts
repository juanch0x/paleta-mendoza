import {
  can,
  type PanelAction,
  type PanelSection,
  type ActingUser,
} from "../access/permissions";
import { CLUBS_PATH } from "./clubs";
import { EVENTOS_PATH } from "./eventos";
import { OPERATORS_PATH } from "./operators";
import { PLAYERS_PATH } from "./players";
import { TOURNAMENTS_PATH } from "./tournaments";

// The panel's menu on /admin, built by role from the permission helper: a
// user sees only the entries `can` lets them open. Hiding an entry is
// convenience; the middleware and each handler decide.
//
// Torneos is listed for both roles (issue 26), and so is Eventos (issue
// 38): the admin's lists hold every tournament and evento, an operator's
// only those assigned to them in draft or in progress.

export type MenuItem = { section: PanelSection; label: string; href: string };

const MENU: readonly (MenuItem & { action: PanelAction })[] = [
  {
    section: "clubs",
    label: "Clubes",
    href: CLUBS_PATH,
    action: { type: "open-section", section: "clubs" },
  },
  {
    section: "players",
    label: "Jugadores",
    href: PLAYERS_PATH,
    action: { type: "open-section", section: "players" },
  },
  {
    section: "operators",
    label: "Operadores",
    href: OPERATORS_PATH,
    action: { type: "open-section", section: "operators" },
  },
  {
    section: "tournaments",
    label: "Torneos",
    href: TOURNAMENTS_PATH,
    action: { type: "view-tournament-list" },
  },
  // Both roles since issue 38: an operator's list holds their eventos.
  {
    section: "eventos",
    label: "Eventos",
    href: EVENTOS_PATH,
    action: { type: "open-section", section: "eventos" },
  },
];

/** The menu entries `user` may open, in menu order. */
export function panelMenu(user: ActingUser): MenuItem[] {
  return MENU.filter(item => can(user, item.action).allowed).map(
    ({ section, label, href }) => ({ section, label, href })
  );
}

/**
 * What /admin shows: the role's menu. An operator's is "Torneos" and
 * "Eventos", whose lists hold their assigned ones (or say they have none).
 */
export type PanelHome = { menu: MenuItem[] };

export function panelHome(user: ActingUser): PanelHome {
  return { menu: panelMenu(user) };
}
