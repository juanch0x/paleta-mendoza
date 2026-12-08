import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
  Category,
  CategoryRepository,
  PlayerRepository,
} from "../../data/repositories/types";
import { buildAnnualTables, type AnnualTable } from "../../domain/annual-table";
import { categorySlug } from "../../domain/categories";
import { buildPeriodViews, type PeriodView } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import { publicPlayers } from "../../domain/public-profile";

/**
 * What the public player pages read: players and categories from D1, and the
 * archived tournaments still bundled as JSON until the legacy tournaments
 * phase. Pages pass the D1 repositories (see `./sources`); tests pass
 * in-memory ones.
 */
export type PublicSources = {
  players: PlayerRepository;
  categories: CategoryRepository;
  archives: ArchivedTournamentRepository;
};

/** The URL names nothing: the page answers 404. */
export type NotFound = { kind: "not-found" };
const NOT_FOUND: NotFound = { kind: "not-found" };

/** The data could not be read (D1 failed): the page answers an error. */
export type Unavailable = { kind: "unavailable" };
const UNAVAILABLE: Unavailable = { kind: "unavailable" };

type Loaded = {
  players: Player[];
  archives: ArchiveRecord[];
  categories: Category[];
};

/**
 * Reads every source, or `UNAVAILABLE` when any read fails. Only the error's
 * type is logged: its message can carry SQL or binding details.
 */
async function load(sources: PublicSources): Promise<Loaded | Unavailable> {
  try {
    const [players, archives, categories] = await Promise.all([
      sources.players.list(),
      sources.archives.list(),
      sources.categories.list(),
    ]);
    return { players, archives, categories };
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

/** The archived tournaments `player` played, in archive order. */
function tournamentsOf(
  player: Player,
  archives: readonly ArchiveRecord[]
): ArchiveRecord[] {
  return archives.filter(tournament =>
    tournament.parejas.some(pareja => pareja.jugadores.includes(player.id))
  );
}

/** Every period view of a profile, the default (path "") first. */
function profileViews(player: Player, archives: readonly ArchiveRecord[]) {
  return buildPeriodViews(tournamentsOf(player, archives), {
    todosLosAnios: true,
    porTorneo: true,
  });
}

/**
 * Players listed on `/jugadores` (and published in `registro.json`);
 * unavailable when the data cannot be read.
 */
export async function listPublicPlayers(
  sources: PublicSources
): Promise<Player[] | Unavailable> {
  const loaded = await load(sources);
  if (isUnavailable(loaded)) return loaded;
  return publicPlayers(loaded.players, loaded.archives);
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
 * the player's period views; unavailable when the data cannot be read.
 */
export async function resolveProfilePage(
  sources: PublicSources,
  params: { id?: string; periodo?: string }
): Promise<ProfilePage | NotFound | Unavailable> {
  const loaded = await load(sources);
  if (isUnavailable(loaded)) return loaded;
  const { players, archives, categories } = loaded;

  const player = publicPlayers(players, archives).find(
    candidate => candidate.id === params.id
  );
  if (!player) return NOT_FOUND;

  const path = params.periodo ?? "";
  const view = profileViews(player, archives).find(v => v.path === path);
  if (!view) return NOT_FOUND;
  return { kind: "profile", player, view, categories };
}

export type StatisticsPage = {
  kind: "statistics";
  view: PeriodView<ArchiveRecord>;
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
 * unavailable when the data cannot be read. Only the requested period's
 * tables are computed.
 */
export async function resolveStatisticsPage(
  sources: PublicSources,
  slug: string | undefined,
  { published }: { published: boolean }
): Promise<StatisticsPage | NotFound | Unavailable> {
  if (!published) return NOT_FOUND;
  const loaded = await load(sources);
  if (isUnavailable(loaded)) return loaded;
  const { players, archives, categories } = loaded;
  const categorias = categories.map(category => category.name);

  let categoria: string | undefined = categorias[0];
  let path = "";
  if (slug !== undefined) {
    const [first, ...rest] = slug.split("/");
    categoria = categorias.find(name => categorySlug(name) === first);
    if (!categoria) return NOT_FOUND;
    path = rest.join("/");
  }

  const view = buildPeriodViews(archives).find(v => v.path === path);
  if (!view) return NOT_FOUND;

  const tables = buildAnnualTables(players, view.torneos, categories).filter(
    table => table.categoria === categoria
  );
  return { kind: "statistics", view, categorias, categoria, tables };
}

/**
 * Every on-demand public URL path, for the on-demand sitemap: `/jugadores/`,
 * every public profile in every period, and `/estadisticas/` in every
 * category and period (none while statistics are unpublished). Paths end in
 * a slash, as the pages are served. Unavailable when the data cannot be read.
 */
export async function listOnDemandPaths(
  sources: PublicSources,
  { statisticsPublished }: { statisticsPublished: boolean }
): Promise<string[] | Unavailable> {
  const loaded = await load(sources);
  if (isUnavailable(loaded)) return loaded;
  const { players, archives, categories } = loaded;
  const withSlash = (...segments: string[]) =>
    `/${segments.filter(Boolean).join("/")}/`;

  const profiles = publicPlayers(players, archives).flatMap(player =>
    profileViews(player, archives).map(view =>
      withSlash("jugadores", player.id, view.path)
    )
  );
  const statistics = statisticsPublished
    ? [
        "/estadisticas/",
        ...buildPeriodViews(archives).flatMap(view =>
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
