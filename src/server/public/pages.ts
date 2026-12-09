import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
  Category,
  CategoryRepository,
  PlayerRepository,
  PublicTournamentRepository,
  TournamentOutline,
} from "../../data/repositories/types";
import {
  annualTablesOf,
  type AnnualTable,
  type AnnualTableEntry,
} from "../../domain/annual-table";
import { categorySlug } from "../../domain/categories";
import { buildPeriodViews, type PeriodView } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import {
  hasPublicProfile,
  publicPlayers,
  publicPlayersAmong,
} from "../../domain/public-profile";

/**
 * What the public player pages read: players, categories and the finished
 * tournaments, all from D1. Pages pass the D1 repositories (see `./sources`);
 * tests pass in-memory ones.
 */
export type PublicSources = {
  players: PlayerRepository;
  categories: CategoryRepository;
  archives: ArchivedTournamentRepository & PublicTournamentRepository;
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
 * `view` with its outlines replaced by the full records of the same
 * tournaments, in the same order: the only tournaments a page reads in full.
 */
async function withRecords(
  sources: PublicSources,
  view: PeriodView<TournamentOutline>
): Promise<PeriodView<ArchiveRecord>> {
  const torneos = await sources.archives.records(
    view.torneos.map(torneo => torneo.slug)
  );
  return { ...view, torneos };
}

/** The tournaments `player` played, in the order given. */
function tournamentsOf(
  player: Player,
  outlines: readonly TournamentOutline[]
): TournamentOutline[] {
  return outlines.filter(tournament =>
    tournament.parejas.some(pareja => pareja.jugadores.includes(player.id))
  );
}

/**
 * Every period view of a profile, the default (path "") first, over the
 * outlines of the tournaments the player played.
 */
function profileViews(player: Player, played: readonly TournamentOutline[]) {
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

export type ProfilePage = {
  kind: "profile";
  player: Player;
  view: PeriodView<ArchiveRecord>;
  categories: Category[];
};

/**
 * The profile at `/jugadores/<id>[/<periodo>]`. Not found when no player has
 * that slug, the player has no public profile, or the period is not one of
 * the player's period views; unavailable when the data cannot be read. Only
 * the tournaments of the period shown are read in full.
 */
export async function resolveProfilePage(
  sources: PublicSources,
  params: { id?: string; periodo?: string }
): Promise<ProfilePage | NotFound | Unavailable> {
  const id = params.id ?? "";
  const loaded = await load(() =>
    Promise.all([
      sources.players.list(),
      sources.archives.outlinesOf(id),
      sources.categories.list(),
    ])
  );
  if (isUnavailable(loaded)) return loaded;
  const [players, played, categories] = loaded;

  const player = players.find(candidate => candidate.id === params.id);
  if (!player || !hasPublicProfile(player, played)) return NOT_FOUND;

  const path = params.periodo ?? "";
  const outlineView = profileViews(player, played).find(v => v.path === path);
  if (!outlineView) return NOT_FOUND;
  const view = await load(() => withRecords(sources, outlineView));
  if (isUnavailable(view)) return view;
  return { kind: "profile", player, view, categories };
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

/**
 * The annual tables at `/estadisticas[/<categoria>[/<periodo>]]`.
 * `/estadisticas` shows the highest category of the latest period. Not found
 * when the page is unpublished, or the category or period is unknown;
 * unavailable when the data cannot be read. No tournament is read in full:
 * D1 aggregates the shown category's figures over the period's tournaments
 * (`annualFigures`), and only ranking happens here.
 */
export async function resolveStatisticsPage(
  sources: PublicSources,
  slug: string | undefined,
  { published }: { published: boolean }
): Promise<StatisticsPage | NotFound | Unavailable> {
  if (!published) return NOT_FOUND;
  const loaded = await load(() =>
    Promise.all([
      sources.players.list(),
      sources.archives.outlines(),
      sources.categories.list(),
    ])
  );
  if (isUnavailable(loaded)) return loaded;
  const [players, outlines, categories] = loaded;
  const categorias = categories.map(category => category.name);

  let categoria: string | undefined = categorias[0];
  let path = "";
  if (slug !== undefined) {
    const [first, ...rest] = slug.split("/");
    categoria = categorias.find(name => categorySlug(name) === first);
    if (!categoria) return NOT_FOUND;
    path = rest.join("/");
  }

  const view = buildPeriodViews(outlines).find(v => v.path === path);
  if (!view) return NOT_FOUND;
  if (categoria === undefined)
    return { kind: "statistics", view, categorias, categoria, tables: [] };

  const shown = categoria;
  const figures = await load(() =>
    sources.archives.annualFigures(
      view.torneos.map(torneo => torneo.slug),
      shown
    )
  );
  if (isUnavailable(figures)) return figures;
  const byId = new Map(players.map(player => [player.id, player]));
  const entries = figures.filas.flatMap(({ jugador, posicion, figures }) => {
    const player = byId.get(jugador);
    return player
      ? [{ player, categoria: shown, posicion, figures } as AnnualTableEntry]
      : [];
  });
  const tables = annualTablesOf(entries, figures.periodEnd, categories);
  return { kind: "statistics", view, categorias, categoria, tables };
}

/**
 * Every on-demand public URL path, for the on-demand sitemap: `/jugadores/`,
 * every public profile in every period, and `/estadisticas/` in every
 * category and period (none while statistics are unpublished). Paths end in
 * a slash, as the pages are served. Unavailable when the data cannot be read.
 * Reads no match.
 */
export async function listOnDemandPaths(
  sources: PublicSources,
  { statisticsPublished }: { statisticsPublished: boolean }
): Promise<string[] | Unavailable> {
  const loaded = await load(() =>
    Promise.all([
      sources.players.list(),
      sources.archives.outlines({ withPlayers: true }),
      sources.categories.list(),
    ])
  );
  if (isUnavailable(loaded)) return loaded;
  const [players, outlines, categories] = loaded;
  const withSlash = (...segments: string[]) =>
    `/${segments.filter(Boolean).join("/")}/`;

  const profiles = publicPlayers(players, outlines).flatMap(player =>
    profileViews(player, tournamentsOf(player, outlines)).map(view =>
      withSlash("jugadores", player.id, view.path)
    )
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
