/**
 * An official category as the ordering needs it. The `Category` of the
 * category repository has this shape, so its list can be passed as is.
 */
export type OrderedCategory = {
  /** The text the archives store, such as `Primera`. */
  name: string;
  /** A lower value is a higher category. */
  sortOrder: number;
};

/** True when `categoria` names a category of `categories`. */
export function isOfficialCategory(
  categoria: string,
  categories: readonly OrderedCategory[]
): boolean {
  return categories.some(category => category.name === categoria);
}

/** The `sortOrder` of a category name, or undefined when it is unknown. */
function sortOrderOf(
  categoria: string,
  categories: readonly OrderedCategory[]
): number | undefined {
  return categories.find(category => category.name === categoria)?.sortOrder;
}

/**
 * Orders categories highest first (Primera before Segunda) by their
 * `sortOrder` in `categories`. Unknown categories go last, alphabetically.
 */
export function compareCategories(
  a: string,
  b: string,
  categories: readonly OrderedCategory[]
): number {
  const rankA = sortOrderOf(a, categories);
  const rankB = sortOrderOf(b, categories);
  if (rankA !== undefined && rankB !== undefined && rankA !== rankB)
    return rankA - rankB;
  if (rankA !== undefined && rankB === undefined) return -1;
  if (rankA === undefined && rankB !== undefined) return 1;
  return a.localeCompare(b, "es");
}

/** A comparator for `Array.prototype.sort` that orders categories highest first. */
export function byCategoryOrder(
  categories: readonly OrderedCategory[]
): (a: string, b: string) => number {
  return (a, b) => compareCategories(a, b, categories);
}

/**
 * True when category `a` is lower than category `b` (e.g. Tercera vs
 * Segunda). False when either category is unknown.
 */
export function isLowerCategory(
  a: string,
  b: string,
  categories: readonly OrderedCategory[]
): boolean {
  const rankA = sortOrderOf(a, categories);
  const rankB = sortOrderOf(b, categories);
  return rankA !== undefined && rankB !== undefined && rankA > rankB;
}

/** How an entry of the category history moves a player. */
export type CategoryChange = "ascenso" | "descenso" | "none";

/**
 * The change from the `previous` category to the `current` one: an ascenso
 * when `current` is higher (lower `sortOrder`), a descenso when it is lower.
 * The first entry of a history (no `previous`), the same category or an
 * unknown category is no change.
 */
export function categoryChange(
  previous: string | undefined,
  current: string,
  categories: readonly OrderedCategory[]
): CategoryChange {
  if (previous === undefined) return "none";
  if (isLowerCategory(previous, current, categories)) return "ascenso";
  if (isLowerCategory(current, previous, categories)) return "descenso";
  return "none";
}

/** URL segment for a category: "Séptima" becomes "septima". */
export function categorySlug(categoria: string): string {
  return categoria
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
