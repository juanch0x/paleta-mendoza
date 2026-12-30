import { panelSectionOf } from "../access/admin-guard";
import {
  can,
  type PanelAction,
  type PanelRole,
  type PanelSection,
  type ActingUser,
} from "../access/permissions";
import { ADMIN_HOME_PATH } from "../auth/paths";
import { CLUBS_PATH } from "./clubs";
import { EVENTOS_PATH } from "./eventos";
import { OPERATORS_PATH } from "./operators";
import { PLAYERS_PATH } from "./players";
import { TOURNAMENTS_PATH } from "./tournaments";

// The panel's menu, built by role from the permission helper: a user sees
// only the entries `can` lets them open. Hiding an entry is convenience; the
// middleware and each handler decide. One list, in one order, for every
// place that shows it: the bottom bar and "Más" on phones, the sidebar on
// desktop, and /admin.
//
// Torneos is listed for both roles (issue 26), and so is Eventos (issue
// 38): the admin's lists hold every tournament and evento, an operator's
// only those assigned to them in draft or in progress.

/** "Más": the phone's screen with the other sections and the account. */
export const MORE_PATH = "/admin/mas";

export type MenuItem = { section: PanelSection; label: string; href: string };

type MenuEntry = MenuItem & {
  action: PanelAction;
  /** What the section holds, said under its name on "Más". */
  about?: string;
};

const HOME: MenuEntry = {
  section: "home",
  label: "Inicio",
  href: ADMIN_HOME_PATH,
  action: { type: "open-section", section: "home" },
};

const MORE: MenuEntry = {
  section: "more",
  label: "Más",
  href: MORE_PATH,
  action: { type: "open-section", section: "more" },
};

/** The everyday sections, always in sight. */
const DAILY: readonly MenuEntry[] = [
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

/** The other sections: under "Más" on phones. */
const OTHER: readonly MenuEntry[] = [
  {
    section: "players",
    label: "Jugadores",
    href: PLAYERS_PATH,
    action: { type: "open-section", section: "players" },
    about: "Registro y categorías",
  },
  {
    section: "clubs",
    label: "Clubes",
    href: CLUBS_PATH,
    action: { type: "open-section", section: "clubs" },
    about: "Sedes de los torneos",
  },
  {
    section: "operators",
    label: "Operadores",
    href: OPERATORS_PATH,
    action: { type: "open-section", section: "operators" },
    about: "Cuentas para cargar resultados",
  },
];

const allowed = (user: ActingUser, entries: readonly MenuEntry[]) =>
  entries.filter(entry => can(user, entry.action).allowed);

const toItem = ({ section, label, href }: MenuEntry): MenuItem => ({
  section,
  label,
  href,
});

/** The sections `user` may open, in menu order. */
export function panelMenu(user: ActingUser): MenuItem[] {
  return allowed(user, [...DAILY, ...OTHER]).map(toItem);
}

/** The rows of "Más": the sections with no place in the bottom bar. */
export function moreSections(
  user: ActingUser
): (MenuItem & { about?: string })[] {
  return allowed(user, OTHER).map(entry => ({
    ...toItem(entry),
    about: entry.about,
  }));
}

/**
 * An entry of the fixed menu. `current` is its `aria-current`: `page` on the
 * section's own page, `true` on a screen inside it.
 */
export type NavItem = MenuItem & { current?: "page" | "true" };

/**
 * The fixed menu on the panel page at `pathname`: the sidebar is `daily` and,
 * apart from them, `more`; the bottom bar is `bar`, where "Más" stands for
 * the sections in `more`, also when one of them is the current one.
 */
export type PanelNav = { daily: NavItem[]; more: NavItem[]; bar: NavItem[] };

export function panelNav(user: ActingUser, pathname: string): PanelNav {
  const section = panelSectionOf(pathname);
  const path = pathname.replace(/\/+$/, "").toLowerCase();
  const mark = (entry: MenuEntry): NavItem => ({
    ...toItem(entry),
    ...(entry.section === section && {
      current: path === entry.href ? "page" : "true",
    }),
  });

  const daily = allowed(user, [HOME, ...DAILY]).map(mark);
  const more = allowed(user, OTHER).map(mark);
  const inMore = more.some(item => item.current);
  const bar = [
    ...daily,
    ...allowed(user, [MORE]).map(
      (entry): NavItem =>
        inMore ? { ...toItem(entry), current: "true" } : mark(entry)
    ),
  ];
  return { daily, more, bar };
}

const ROLE_LABELS: Record<PanelRole, string> = {
  admin: "Administrador",
  operator: "Operador",
};

/** Who is signed in, for the sidebar and "Más": the email without a name. */
export function panelAccount({
  user,
  role,
}: {
  user: { name: string; email: string };
  role: PanelRole;
}): { name: string; roleLabel: string } {
  return { name: user.name.trim() || user.email, roleLabel: ROLE_LABELS[role] };
}
