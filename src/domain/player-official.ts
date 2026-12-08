import { isoYear } from "./archived-tournament.js";
import {
  categoryChange,
  type CategoryChange,
  type OrderedCategory,
} from "./categories.js";
import type { CategoriaOficial, Player, PosicionAnual } from "./player.js";

/**
 * The official category in effect on `fecha` (ISO date): the latest entry
 * whose `desde` is on or before that date. Undefined when none applies.
 */
export function categoryOn(
  player: Partial<Player>,
  fecha: string
): CategoriaOficial | undefined {
  let current: CategoriaOficial | undefined;
  for (const entry of player.categorias ?? []) {
    if (entry.desde > fecha) continue;
    if (!current || entry.desde >= current.desde) current = entry;
  }
  return current;
}

/**
 * The player's position in effect in `anio`: a row holds from its year on,
 * so this is the latest row whose `anio` is on or before `anio`, like
 * `categoryOn`. Undefined when none applies.
 */
export function positionIn(
  player: Partial<Player>,
  anio: number
): PosicionAnual | undefined {
  let current: PosicionAnual | undefined;
  for (const entry of player.posiciones ?? []) {
    if (entry.anio > anio) continue;
    if (!current || entry.anio >= current.anio) current = entry;
  }
  return current;
}

export type OfficialProfile = {
  /** Category in effect on the reference date. */
  categoria: CategoriaOficial | undefined;
  /** Position for the reference date's year. */
  posicion: PosicionAnual | undefined;
  /** Category changes that took effect during that year, up to `hoy`. */
  cambios: CambioDeCategoria[];
};

/** An entry of the category history with the change it makes. */
export type CambioDeCategoria = CategoriaOficial & {
  /** The previous entry's category; undefined for the first entry. */
  anterior: string | undefined;
  cambio: CategoryChange;
};

/**
 * The player's category history, oldest first, each entry with the change
 * derived from the previous entry by the categories' `sortOrder`.
 */
export function categoryHistory(
  player: Partial<Player>,
  categories: readonly OrderedCategory[]
): CambioDeCategoria[] {
  const history = [...(player.categorias ?? [])].sort((a, b) =>
    a.desde.localeCompare(b.desde)
  );
  return history.map((entry, index) => {
    const anterior = index > 0 ? history[index - 1].categoria : undefined;
    return {
      ...entry,
      anterior,
      cambio: categoryChange(anterior, entry.categoria, categories),
    };
  });
}

/**
 * Official category and position of a player as of `hoy` (ISO date), plus
 * the category changes of that year. Pure; works for players without data.
 */
export function buildOfficialProfile(
  player: Player,
  hoy: string,
  categories: readonly OrderedCategory[]
): OfficialProfile {
  const anio = isoYear(hoy);
  return {
    categoria: categoryOn(player, hoy),
    posicion: positionIn(player, anio),
    cambios: categoryHistory(player, categories).filter(
      entry =>
        entry.anterior !== undefined &&
        entry.desde <= hoy &&
        isoYear(entry.desde) === anio
    ),
  };
}

/**
 * The profile line of a category change, such as "Desde el 28/08/2026: de
 * Tercera a Segunda (ascenso)". A change that is neither an ascenso nor a
 * descenso (an unknown or repeated category) has no suffix.
 */
export function describeCategoryChange(cambio: CambioDeCategoria): string {
  const fecha = cambio.desde.split("-").reverse().join("/");
  const suffix = cambio.cambio === "none" ? "" : ` (${cambio.cambio})`;
  return `Desde el ${fecha}: de ${cambio.anterior} a ${cambio.categoria}${suffix}`;
}
