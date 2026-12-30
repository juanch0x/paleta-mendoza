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
   * Its result screen, with the link's whole name for screen readers (the
   * match, its day and the tournament). None while a pair is undecided: it
   * takes no result.
   */
  link?: { href: string; label: string };
};

export type HomeCard = {
  /** Unique on the page: the two kinds may share a slug. */
  id: string;
  name: string;
  /** "Torneo · Regatas". */
  about: string;
  /** "Ver todos los partidos". */
  matchesHref: string;
  /** The "Demora y aviso" row. */
  liveStatus?: LiveStatusRow;
} & (
  | {
      /** "Hoy: 3 de 7 partidos con resultado". */
      today: string;
      /** Only with forgotten matches: how many, and the first to load. */
      forgotten?: { title: string; several: boolean; match?: HomeMatch };
      /** "Próximo a cargar". */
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
  load: "No pudimos cargar lo que está en curso. Revisá tu conexión y volvé a intentar.",
  card: "No pudimos cargar los partidos. Revisá tu conexión y volvé a intentar.",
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
  today: string;
  forgotten: number;
  /** The oldest forgotten match that takes a result, else the oldest. */
  oldest?: MatchListFacts;
  /**
   * The next match that takes a result; when none does, the next one left,
   * so the card says what it waits for.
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
  const next = upcoming.find(m => m.ready) ?? upcoming[0];
  return {
    today: todayLine(matches, today, next),
    forgotten: missed.length,
    oldest: missed.find(m => m.ready) ?? missed[0],
    next,
  };
}

/**
 * How today is going, or when the next matches are. The day is left out when
 * `next`, shown under it, is on a later one (an undecided pair was skipped):
 * two "next" days would contradict each other.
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

/** Reads the match `facts` names and says what its row shows. */
async function homeMatch(
  item: Item,
  matches: HomePageOptions["matches"],
  facts: MatchListFacts | undefined,
  today: string
): Promise<HomeMatch | undefined> {
  if (!facts) return undefined;
  const match = await matches.get(item.slug, facts.id);
  // Deleted since the matches were read.
  if (!match) return undefined;
  const day = dayOf(match.scheduledAt);
  const otherDay = day !== undefined && day !== today;
  // The list it goes back to after saving opens on today by default, so a
  // match that is not there says where it is: its day, or every day.
  const href = resultPath(
    item,
    match.id,
    !day ? { day: ALL_DAYS } : otherDay ? { day } : {}
  );
  const row = matchRow(match, {
    categoryName: match.categoryName,
    stage: { id: match.stageId, name: match.stageName },
    edit: { kind: "link", href },
    missingResult: false,
  });
  return {
    when: !day
      ? NO_DATE
      : otherDay
        ? `${dayShort(day)} · ${row.time}`
        : row.time,
    category: row.category,
    sides: [row.sides[0].name, row.sides[1].name],
    ...(row.ready && {
      link: {
        href,
        label: [row.label, otherDay && `${dayHeading(day)}.`, `${item.name}.`]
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
  const card = (hasResults: boolean) => {
    // The lists already say whose it is: an operator's holds only theirs.
    const operatorIds = panel.role === "admin" ? [] : [panel.user.id];
    const liveStatus = liveStatusRow(panel, {
      ...item,
      hasResults,
      operatorIds,
    });
    return {
      id: `${item.kind}-${item.slug}`,
      name: item.name,
      about: about(item),
      matchesHref: matchesPath(item),
      ...(liveStatus && { liveStatus }),
    };
  };
  try {
    const facts = await matches.facts(item.slug);
    const summary = homeSummary(facts, today);
    const [oldest, next] = await Promise.all([
      homeMatch(item, matches, summary.oldest, today),
      homeMatch(item, matches, summary.next, today),
    ]);
    return {
      ...card(facts.some(hasResult)),
      today: summary.today,
      ...(summary.forgotten > 0 && {
        forgotten: {
          title:
            summary.forgotten === 1
              ? "Quedó 1 partido sin cargar"
              : `Quedaron ${summary.forgotten} partidos sin cargar`,
          several: summary.forgotten > 1,
          ...(oldest && { match: oldest }),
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
