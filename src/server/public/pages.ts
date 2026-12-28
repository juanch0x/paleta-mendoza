import type {
  ArchivedTournamentRepository,
  Category,
  CategoryRepository,
  PlayerRepository,
  PublicPageReads,
  PublicTournamentRepository,
  TournamentOutline,
} from "../../data/repositories/types";
import { annualTablesOf, type AnnualTable } from "../../domain/annual-table";
import { tournamentYear } from "../../domain/archived-tournament";
import { categorySlug } from "../../domain/categories";
import { buildPeriodViews, type PeriodView } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import { historialOf, type PlayerHistorial } from "../../domain/player-record";
import { publicPlayersAmong } from "../../domain/public-profile";

/**
 * What the public player pages read, all from D1: players, categories and
 * the finished tournaments, plus `pages`, the reads shaped for each page.
 * Pages pass the D1 adapters (see `./sources`); tests pass in-memory ones.
 */
export type PublicSources = {
  players: PlayerRepository;
  categories: CategoryRepository;
  archives: ArchivedTournamentRepository & PublicTournamentRepository;
  pages: PublicPageReads;
};

/** The URL names nothing: the page answers 404. */
export type NotFound = { kind: "not-found" };
const NOT_FOUND: NotFound = { kind: "not-found" };

/** The data could not be read (D1 failed): the page answers an error. */
export type Unavailable = { kind: "unavailable" };
const UNAVAILABLE: Unavailable = { kind: "unavailable" };

/**
 * Runs the reads, or answers `UNAVAILABLE` when any of them fails. Only the
 * error's type is logged: its message can carry SQL or binding details.
 */
async function load<T>(reads: () => Promise<T>): Promise<T | Unavailable> {
  try {
    return await reads();
  } catch (error) {
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Public page data failed to load (${error instanceof Error ? error.name : "unknown error"}).`
    );
    return UNAVAILABLE;
  }
}

/** Whether a result is `Unavailable`. */
export function isUnavailable(value: object): value is Unavailable {
  return "kind" in value && value.kind === "unavailable";
}

/**
 * Every period view of a profile, the default (path "") first, over the
 * outlines of the tournaments the player played.
 */
function profileViews(played: readonly TournamentOutline[]) {
  return buildPeriodViews(played, { todosLosAnios: true, porTorneo: true });
}

/**
 * Players listed on `/jugadores` (and published in `registro.json`);
 * unavailable when the data cannot be read. Reads only who played, no
 * tournament.
 */
export async function listPublicPlayers(
  sources: PublicSources
): Promise<Player[] | Unavailable> {
  const loaded = await load(() =>
    Promise.all([sources.players.list(), sources.archives.playerSlugs()])
  );
  if (isUnavailable(loaded)) return loaded;
  const [players, played] = loaded;
  return publicPlayersAmong(players, new Set(played));
}

/** A player's titles, runner-up places and record over the period shown. */
export type ProfileStats = {
  titulos: number;
  subcampeonatos: number;
  historial: PlayerHistorial;
};

export type ProfilePage = {
  kind: "profile";
  player: Player;
  view: PeriodView<TournamentOutline>;
  categories: Category[];
  stats: ProfileStats;
};

/**
 * The profile at `/jugadores/<id>[/<periodo>]`. Not found when no player has
 * that slug, the player has no public profile, or the period is not one of
 * the player's period views; unavailable when the data cannot be read. The
 * store sends the player's figures per pair and tournament, never a match;
 * the page keeps those of the period shown.
 */
export async function resolveProfilePage(
  sources: PublicSources,
  params: { id?: string; periodo?: string }
): Promise<ProfilePage | NotFound | Unavailable> {
  const loaded = await load(() => sources.pages.profile(params.id ?? ""));
  if (isUnavailable(loaded)) return loaded;
  const { player, played, categories, records } = loaded;
  // `played` lists only the tournaments the player played in.
  const playedAny = new Set(played.length ? [player?.id ?? ""] : []);
  if (!player || !publicPlayersAmong([player], playedAny).length)
    return NOT_FOUND;

  const path = params.periodo ?? "";
  const view = profileViews(played).find(v => v.path === path);
  if (!view) return NOT_FOUND;
  const years = new Map(
    view.torneos.map(torneo => [torneo.slug, tournamentYear(torneo)])
  );
  const historial = historialOf(
    records.flatMap(record =>
      years.has(record.torneo)
        ? [{ ...record, anio: years.get(record.torneo) }]
        : []
    ),
    categories
  );
  const { titulos, subcampeonatos } = historial.total;
  return {
    kind: "profile",
    player,
    view,
    categories,
    stats: { titulos, subcampeonatos, historial },
  };
}

export type StatisticsPage = {
  kind: "statistics";
  view: PeriodView<TournamentOutline>;
  /** Category tabs: every official category, highest first. */
  categorias: string[];
  /** The category shown; undefined when there are no categories. */
  categoria: string | undefined;
  tables: AnnualTable[];
};

/** Whether two lists hold the same strings, in any order. */
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length &&
  [...a].sort().join("\n") === [...b].sort().join("\n");

/**
 * The annual tables at `/estadisticas[/<categoria>[/<periodo>]]`.
 * `/estadisticas` shows the highest category of the latest period. Not found
 * when the page is unpublished, or the category or period is unknown;
 * unavailable when the data cannot be read. No tournament is read in full:
 * the store aggregates the shown category's figures, one row per player, in
 * the same round trip as the periods and categories (`statistics`). Only
 * when that guess is not the period and category resolved here does the
 * page ask for them again (`annualFigures`).
 */
export async function resolveStatisticsPage(
  sources: PublicSources,
  slug: string | undefined,
  { published }: { published: boolean }
): Promise<StatisticsPage | NotFound | Unavailable> {
  if (!published) return NOT_FOUND;
  const [first, ...rest] = slug?.split("/") ?? [];
  const path = rest.join("/");
  const loaded = await load(() =>
    sources.pages.statistics({ categoria: first, periodo: path })
  );
  if (isUnavailable(loaded)) return loaded;
  const { outlines, categories, guess } = loaded;
  const categorias = categories.map(category => category.name);

  let categoria: string | undefined = categorias[0];
  if (slug !== undefined) {
    categoria = categorias.find(name => categorySlug(name) === first);
    if (!categoria) return NOT_FOUND;
  }

  const view = buildPeriodViews(outlines).find(v => v.path === path);
  if (!view) return NOT_FOUND;
  if (categoria === undefined)
    return { kind: "statistics", view, categorias, categoria, tables: [] };

  const slugs = view.torneos.map(torneo => torneo.slug);
  const shown = categoria;
  const filas =
    guess.categoria === categoria && sameSet(guess.slugs, slugs)
      ? guess.filas
      : await load(() => sources.pages.annualFigures(slugs, shown));
  if (isUnavailable(filas)) return filas;
  const tables = annualTablesOf(filas, categories);
  return { kind: "statistics", view, categorias, categoria, tables };
}

/**
 * Every on-demand public URL path, for the on-demand sitemap: `/jugadores/`,
 * every public profile in every period, and `/estadisticas/` in every
 * category and period (none while statistics are unpublished). Paths end in
 * a slash, as the pages are served. Unavailable when the data cannot be read.
 * Reads no pair and no match: only who played which tournament.
 */
export async function listOnDemandPaths(
  sources: PublicSources,
  { statisticsPublished }: { statisticsPublished: boolean }
): Promise<string[] | Unavailable> {
  const loaded = await load(() => sources.pages.sitemap());
  if (isUnavailable(loaded)) return loaded;
  const { players, outlines, played, categories } = loaded;
  const withSlash = (...segments: string[]) =>
    `/${segments.filter(Boolean).join("/")}/`;

  const playedBy = new Map<string, Set<string>>();
  for (const [player, torneo] of played) {
    const set = playedBy.get(player) ?? new Set();
    set.add(torneo);
    playedBy.set(player, set);
  }
  const profiles = players.flatMap(id =>
    profileViews(
      outlines.filter(outline => playedBy.get(id)?.has(outline.slug))
    ).map(view => withSlash("jugadores", id, view.path))
  );
  const statistics = statisticsPublished
    ? [
        "/estadisticas/",
        ...buildPeriodViews(outlines).flatMap(view =>
          categories.map(category =>
            withSlash("estadisticas", categorySlug(category.name), view.path)
          )
        ),
      ]
    : [];

  return ["/jugadores/", ...profiles, ...statistics];
}

/** XML-escapes text for a sitemap `<loc>`. */
const escapeXml = (text: string) =>
  text.replace(
    /[&<>'"]/g,
    character =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&apos;",
        '"': "&quot;",
      })[character] ?? character
  );

/** A sitemaps.org `<urlset>` with one `<url>` per path, absolute on `site`. */
export function buildSitemapXml(paths: readonly string[], site: URL): string {
  const urls = paths
    .map(path => `<url><loc>${escapeXml(new URL(path, site).href)}</loc></url>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
