import {
  can,
  type PanelAction,
  type PanelRole,
  type PanelSection,
  type ActingUser,
} from "../access/permissions";
import { CLUBS_PATH } from "./clubs";
import { OPERATORS_PATH } from "./operators";
import { PLAYERS_PATH } from "./players";
import { TOURNAMENTS_PATH } from "./tournaments";

// The panel's menu on /admin, built by role from the permission helper: a
// user sees only the entries `can` lets them open. Hiding an entry is
// convenience; the middleware and each handler decide.
//
// Torneos is listed for whoever may see the tournaments list: only the admin
// until issue 26 opens it to operators. Until then /admin shows an operator
// their (empty) Torneos block itself.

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
    action: { type: "view-tournaments" },
  },
];

/** The menu entries `user` may open, in menu order. */
export function panelMenu(user: ActingUser): MenuItem[] {
  return MENU.filter(item => can(user, item.action).allowed).map(
    ({ section, label, href }) => ({ section, label, href })
  );
}

export const NO_TOURNAMENTS_COPY = "Todavía no tenés torneos asignados.";

/**
 * What /admin shows: the role's menu, and for a user who may open the
 * Torneos section but not see the list yet (an operator, until issue 26)
 * the Torneos block with its empty copy (`tournaments`; `null` otherwise).
 */
export type PanelHome = {
  menu: MenuItem[];
  tournaments: { emptyCopy: string } | null;
};

export function panelHome(user: ActingUser, role: PanelRole): PanelHome {
  const menu = panelMenu(user);
  return {
    menu,
    tournaments:
      role === "operator" &&
      can(user, { type: "open-section", section: "tournaments" }).allowed &&
      !menu.some(item => item.section === "tournaments")
        ? { emptyCopy: NO_TOURNAMENTS_COPY }
        : null,
  };
}
