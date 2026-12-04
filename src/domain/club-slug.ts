// Text helpers for club names and ids. Pure and dependency-free: the server
// uses them to derive and validate a club's id, and the create form's
// browser script imports the same module to preview the id while typing.

/** Most code points a club id may have. */
export const CLUB_ID_MAX_LENGTH = 60;

/**
 * Removes invisible characters: format characters (`\p{Cf}`: zero-width
 * spaces and joiners, soft hyphens, direction marks) are dropped, and control
 * characters (`\p{Cc}`: tabs, newlines, NUL) become a space, so words they
 * separated stay apart. Runs before any trim, empty or length check.
 */
export function stripInvisible(raw: string): string {
  return raw.replace(/\p{Cf}/gu, "").replace(/\p{Cc}/gu, " ");
}

/** Length in Unicode code points, not UTF-16 units ("🏓" counts as 1). */
export function codePointLength(value: string): number {
  return [...value].length;
}

/**
 * The id (slug) for a club name: invisible characters stripped, accents
 * removed (`Maipú` → `maipu`, `ñ` → `n`), lowercase, every run of other
 * characters turned into one hyphen, no hyphen at either end, and at most
 * {@link CLUB_ID_MAX_LENGTH} code points. Empty when the name has no letter
 * or digit (for example only emoji or punctuation).
 */
export function slugify(name: string): string {
  return stripInvisible(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CLUB_ID_MAX_LENGTH)
    .replace(/-+$/, "");
}
