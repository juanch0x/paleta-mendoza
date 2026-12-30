import { forgottenMatches, hasResult } from "../../domain/forgotten-matches";
import {
  dayHeading,
  dayOf,
  dayShort,
  mendozaToday,
} from "../../domain/match-schedule";
import type { TournamentKind } from "../../domain/tournament-kind";
import type {
  EventoAdminRepository,
  MatchAdminRepository,
  MatchListFacts,
  TournamentAdminRepository,
  TournamentListEntry,
} from "../../data/repositories/types";
import { can } from "../access/permissions";
import { eventoListPage } from "./eventos";
import { matchRow } from "./match-row";
import {
  ALL_DAYS,
  byDateAndTime,
  editMatchPath,
  matchDays,
  matchesPath,
  NO_DATE,
  resultPath,
} from "./tournament-matches";
import { liveStatusRow, type LiveStatusRow } from "./tournament-live-status";
import {
  panelRoute,
  type RouteContext,
  type RouteOutcome,
} from "./tournament-route";
import {
  defaultLog,
  logFailure,
  permissionFor,
  tournamentListPage,
  tournamentPath,
  type Logger,
  type PageResult,
  type Panel,
} from "./tournaments";

// The panel's home (`/admin`), for both roles: one card per torneo or evento
// in progress, with how today is going, what was forgotten and the next
// match to load, which leads straight to its result screen (spec:
// .scratch/admin-redesign/spec.md). With nothing in progress, the admin
// gets the draft to go on with and an operator a message.
//
// What is listed is what the Torneos and Eventos lists hold, through their
// own handlers: an operator only sees what is assigned to them. Which match
// is forgotten is decided by `forgottenMatches`, as on the matches page.
//
// Reads: the two lists; one lean read of the matches (`facts`) per card; and
// one row per match shown (at most two per card), for its names. Only reads.

/** A match on a card: when, its category and both pairs. */
export type HomeMatch = {
  /** "17:45" today, "Jue 31 dic · 17:45" on another day, or "Sin fecha". */
  when: string;
  category: string;
  sides: [string, string];
  /**
   * Its result screen; while a pair is undecided it takes no result, so the
   * edit screen, where the pairs are chosen, and nothing for a user who may
   * not edit it. `label` is the link's whole name for screen readers (the
   * match, its day and the tournament) and holds `text`, what it shows.
   */
  link?: { href: string; label: string; text: "Cargar" | "Elegir parejas" };
  /** A pair is undecided. */
  undecided: boolean;
  /** Its day has not come: nothing to load yet, so its link is quiet. */
  later: boolean;
};

export type HomeCard = {
  /** Unique on the page: the two kinds may share a slug. */
  id: string;
  name: string;
  /** "Torneo en curso · Regatas". */
  about: string;
  /** "Ver todos los partidos". */
  matchesHref: string;
  /** The "Demora y aviso" row. */
  liveStatus?: LiveStatusRow;
} & (
  | {
      /** "Hoy: 3 de 7 partidos con resultado". */
      today?: string;
      /** Every result of today, or of the whole tournament, is loaded. */
      done?: string;
      /** All of it is loaded: where the admin finishes the tournament. */
      finish?: { href: string; value: string };
      /** Only with forgotten matches: how many, and the first to load. */
      forgotten?: {
        title: string;
        match?: HomeMatch;
        /** With several, the list with all of them and nothing else. */
        all?: { href: string; text: string };
      };
      /** "Próximo a cargar", or "Próximo partido" on a later day. */
      next?: HomeMatch;
    }
  /** Its matches could not be read: no count, which would be wrong. */
  | { failure: "load" }
);

/** A draft to go on with, when nothing is in progress. */
export type HomeDraft = { name: string; about: string; href: string };

export type HomeView =
  | {
      cards: HomeCard[];
      /** The list that could not be read, said next to the other's cards. */
      unread?: "torneos" | "eventos";
    }
  | { empty: string; hint?: string; draft?: HomeDraft }
  | { failure: "load" };

export const HOME_FAILURES = {
  // Whoever reads these got the page: their connection is not to blame.
  load: "No pudimos cargar lo que está en curso. Volvé a intentar en un momento.",
  card: "No pudimos cargar los partidos. Volvé a intentar en un momento.",
  torneos:
    "No pudimos cargar los torneos. Puede haber uno en curso que no ves acá.",
  eventos:
    "No pudimos cargar los eventos. Puede haber alguno en curso que no ves acá.",
} as const;

export const HOME_EMPTY = {
  admin: "No hay ningún torneo ni evento en curso.",
  adminHint: "Cuando empiece uno, va a aparecer acá.",
  operator: "No tenés torneos ni eventos en curso.",
  operatorHint: "Cuando empiece uno que tengas asignado, va a aparecer acá.",
} as const;

export type HomePageOptions = {
  /** `Astro.locals.panel`; `undefined` is refused. */
  panel: Panel | undefined;
  tournaments: Pick<TournamentAdminRepository, "list" | "listAssignedTo">;
  eventos: Pick<EventoAdminRepository, "list" | "listAssignedTo">;
  matches: Pick<MatchAdminRepository, "facts" | "get">;
  eventoMatches: Pick<MatchAdminRepository, "facts" | "get">;
  /** The current instant; tests fix it, else the clock's. */
  now?: Date;
  log?: Logger;
};

type Item = TournamentListEntry & { kind: TournamentKind };

const KIND_LABELS: Record<TournamentKind, string> = {
  federation: "Torneo",
  evento: "Evento",
};

const about = (item: Item) => `${KIND_LABELS[item.kind]} · ${item.clubName}`;

/** What a card says of its matches, before any name is read. Pure. */
export type HomeSummary = {
  today?: string;
  done?: "today" | "all";
  forgotten: number;
  /** The oldest forgotten match that takes a result, else the oldest. */
  oldest?: MatchListFacts;
  /**
   * The first match left that takes a result, among those of the next day
   * with any left. When none of that day does, its first one, so the card
   * says what it waits for and never passes over a day.
   */
  next?: MatchListFacts;
};

export function homeSummary(
  matches: readonly MatchListFacts[],
  today: string
): HomeSummary {
  const forgotten = forgottenMatches(matches, today);
  const pending = matches.filter(m => !hasResult(m)).sort(byDateAndTime);
  const missed = pending.filter(m => forgotten.has(m.id));
  const upcoming = pending.filter(m => !forgotten.has(m.id));
  const nextDay = upcoming[0] && dayOf(upcoming[0].scheduledAt);
  const next =
    upcoming.find(m => m.ready && dayOf(m.scheduledAt) === nextDay) ??
    upcoming[0];
  const ofToday = matches.filter(m => dayOf(m.scheduledAt) === today);
  const all = matches.length > 0 && pending.length === 0;
  const done = all
    ? "all"
    : ofToday.length > 0 && ofToday.every(hasResult)
      ? "today"
      : undefined;
  return {
    // Once all is loaded, that says it better than "Hoy no hay partidos.".
    ...((!all || ofToday.length > 0) && {
      today: todayLine(matches, today, next),
    }),
    ...(done && { done }),
    forgotten: missed.length,
    oldest: missed.find(m => m.ready) ?? missed[0],
    next,
  };
}

/**
 * How today is going, or when the next matches are. The day is left out when
 * `next`, shown under it, is on another one (the matches of the first day
 * already have results): two "next" days would contradict each other.
 */
function todayLine(
  matches: readonly MatchListFacts[],
  today: string,
  next: MatchListFacts | undefined
): string {
  if (matches.length === 0) return "Todavía no hay partidos cargados.";
  const ofToday = matches.filter(m => dayOf(m.scheduledAt) === today);
  if (ofToday.length > 0) {
    const played = ofToday.filter(hasResult).length;
    return ofToday.length === 1
      ? `Hoy: ${played} de 1 partido con resultado`
      : `Hoy: ${played} de ${ofToday.length} partidos con resultado`;
  }
  const nextDay = matchDays(matches).find(day => day > today);
  const shownDay = next && dayOf(next.scheduledAt);
  if (!nextDay || (shownDay && shownDay !== nextDay))
    return "Hoy no hay partidos.";
  // "Sábado 13 de febrero", inside a sentence.
  const heading = dayHeading(nextDay);
  return `Hoy no hay partidos. El próximo es el ${heading[0].toLowerCase()}${heading.slice(1)}.`;
}

/** Why a match takes no result yet. */
export const MISSING_PAIRS = "Faltan las parejas para cargar el resultado.";

/** What a card says when nothing is left to load. */
const DONE: Record<TournamentKind, { all: string; open: string }> = {
  federation: {
    all: "Ya están cargados todos los resultados del torneo.",
    open: "Abrir el torneo",
  },
  evento: {
    all: "Ya están cargados todos los resultados del evento.",
    open: "Abrir el evento",
  },
};
const DONE_TODAY = "Ya están cargados todos los resultados de hoy.";

/** Reads the match `facts` names and says what its row shows. */
async function homeMatch(
  item: Item,
  matches: HomePageOptions["matches"],
  facts: MatchListFacts | undefined,
  today: string,
  mayEdit: boolean
): Promise<HomeMatch | undefined> {
  if (!facts) return undefined;
  const match = await matches.get(item.slug, facts.id);
  // Deleted since the matches were read.
  if (!match) return undefined;
  const day = dayOf(match.scheduledAt);
  const otherDay = day !== undefined && day !== today;
  // The list it goes back to after saving opens on today by default, so a
  // match that is not there says where it is: its day, or every day.
  const filters = !day ? { day: ALL_DAYS } : otherDay ? { day } : {};
  const href = resultPath(item, match.id, filters);
  const row = matchRow(match, {
    categoryName: match.categoryName,
    stage: { id: match.stageId, name: match.stageName },
    edit: { kind: "link", href },
    missingResult: false,
  });
  const link = row.ready
    ? { href, text: "Cargar" as const, label: row.label }
    : mayEdit && {
        href: editMatchPath(item, match.id, filters),
        text: "Elegir parejas" as const,
        label: row.label.replace(/^.*?partido/, "Elegir parejas del partido"),
      };
  return {
    when: !day
      ? NO_DATE
      : otherDay
        ? `${dayShort(day)} · ${row.time}`
        : row.time,
    category: row.category,
    sides: [row.sides[0].name, row.sides[1].name],
    undecided: !row.ready,
    later: day !== undefined && day > today,
    ...(link && {
      link: {
        ...link,
        label: [
          // As the row shows it: without a day there is no hour to miss.
          day ? link.label : link.label.replace("sin hora", "sin fecha"),
          otherDay && `${dayHeading(day)}.`,
          `${item.name}.`,
          !row.ready && MISSING_PAIRS,
        ]
          .filter(Boolean)
          .join(" "),
      },
    }),
  };
}

async function homeCard(
  options: HomePageOptions & { panel: Panel },
  item: Item,
  today: string
): Promise<HomeCard> {
  const { panel, log = defaultLog } = options;
  const matches =
    item.kind === "evento" ? options.eventoMatches : options.matches;
  const factsOf = (hasResults: boolean) => ({
    ...item,
    hasResults,
    // The lists already say whose it is: an operator's holds only theirs.
    operatorIds: panel.role === "admin" ? [] : [panel.user.id],
  });
  const card = (hasResults: boolean) => {
    const liveStatus = liveStatusRow(panel, factsOf(hasResults));
    return {
      id: `${item.kind}-${item.slug}`,
      name: item.name,
      about: `${KIND_LABELS[item.kind]} en curso · ${item.clubName}`,
      matchesHref: matchesPath(item),
      ...(liveStatus && { liveStatus }),
    };
  };
  try {
    const facts = await matches.facts(item.slug);
    const summary = homeSummary(facts, today);
    const hasResults = facts.some(hasResult);
    const may = (type: "edit-match" | "finish-tournament") =>
      permissionFor(panel, { type }, factsOf(hasResults)).allowed;
    const mayEdit = may("edit-match");
    const [oldest, next] = await Promise.all([
      homeMatch(item, matches, summary.oldest, today, mayEdit),
      homeMatch(item, matches, summary.next, today, mayEdit),
    ]);
    return {
      ...card(hasResults),
      ...(summary.today && { today: summary.today }),
      ...(summary.done && {
        done: summary.done === "all" ? DONE[item.kind].all : DONE_TODAY,
      }),
      ...(summary.done === "all" &&
        may("finish-tournament") && {
          finish: { href: tournamentPath(item), value: DONE[item.kind].open },
        }),
      ...(summary.forgotten > 0 && {
        forgotten: {
          title:
            summary.forgotten === 1
              ? "Quedó 1 partido sin cargar"
              : `Quedaron ${summary.forgotten} partidos sin cargar`,
          // It was missed, even if a later one of its own day was played early.
          ...(oldest && { match: { ...oldest, later: false } }),
          ...(summary.forgotten > 1 && {
            all: {
              href: matchesPath(item, { day: ALL_DAYS, missing: true }),
              text: `Ver los ${summary.forgotten} sin cargar`,
            },
          }),
        },
      }),
      ...(next && { next }),
    };
  } catch (error) {
    logFailure(log, `home (matches, ${item.kind})`, error);
    return { ...card(false), failure: "load" };
  }
}

/** `/admin`. A list or a card that fails never hides what the others say. */
export async function homePage(
  options: HomePageOptions
): Promise<PageResult<HomeView>> {
  const { panel, now = new Date() } = options;
  if (
    !panel ||
    !permissionFor(panel, { type: "open-section", section: "home" }).allowed
  ) {
    return { kind: "forbidden" };
  }
  const [torneos, eventos] = await Promise.all([
    tournamentListPage(options),
    eventoListPage(options),
  ]);
  if (torneos.kind !== "render" || eventos.kind !== "render") {
    return { kind: "forbidden" };
  }
  const items: Item[] = [
    ...("failure" in torneos.view ? [] : torneos.view.tournaments).map(
      item => ({ ...item, kind: "federation" as const })
    ),
    ...("failure" in eventos.view ? [] : eventos.view.eventos).map(item => ({
      ...item,
      kind: "evento" as const,
    })),
  ];
  const unread =
    "failure" in torneos.view
      ? "torneos"
      : "failure" in eventos.view
        ? "eventos"
        : undefined;

  const inProgress = items.filter(item => item.status === "in_progress");
  if (inProgress.length > 0) {
    const today = mendozaToday(now);
    const cards = await Promise.all(
      inProgress.map(item => homeCard({ ...options, panel }, item, today))
    );
    return {
      kind: "render",
      status: 200,
      view: { cards, ...(unread && { unread }) },
    };
  }
  // "Nothing in progress" is only true when both lists were read.
  if (unread) {
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  if (panel.role !== "admin") {
    return {
      kind: "render",
      status: 200,
      view: { empty: HOME_EMPTY.operator, hint: HOME_EMPTY.operatorHint },
    };
  }
  // The lists come newest first (by creation), and torneos go before
  // eventos: the first draft is the most recent torneo, if there is one.
  const draft = items.find(item => item.status === "draft");
  return {
    kind: "render",
    status: 200,
    view: draft
      ? {
          empty: HOME_EMPTY.admin,
          draft: {
            name: draft.name,
            about: about(draft),
            href: tournamentPath(draft),
          },
        }
      : { empty: HOME_EMPTY.admin, hint: HOME_EMPTY.adminHint },
  };
}

/** How the home's repositories are made; tests pass their own. */
export type HomeRepositories = {
  [Name in
    | "tournaments"
    | "eventos"
    | "matches"
    | "eventoMatches"]: () => Promise<HomePageOptions[Name]>;
};

/** The Worker's repositories, loaded only for a user who passed the check. */
const workerRepositories: HomeRepositories = {
  tournaments: async () =>
    (await import("./database")).tournamentAdminRepository(),
  eventos: async () => (await import("./database")).eventoAdminRepository(),
  matches: async () => (await import("./database")).matchAdminRepository(),
  eventoMatches: async () =>
    (await import("./database")).eventoMatchAdminRepository(),
};

/** Runs the home for the signed-in panel user; anyone else gets the 403. */
export function homeRoute(
  context: RouteContext,
  repositories: HomeRepositories = workerRepositories
): Promise<RouteOutcome<HomeView>> {
  return panelRoute(
    context,
    panel => can(panel.user, { type: "open-section", section: "home" }).allowed,
    async panel => ({
      panel,
      tournaments: await repositories.tournaments(),
      eventos: await repositories.eventos(),
      matches: await repositories.matches(),
      eventoMatches: await repositories.eventoMatches(),
    }),
    homePage
  );
}
