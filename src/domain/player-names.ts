import type { Player } from "./player.js";

/**
 * Normalises a full player name for matching: strips accents, lowercases and
 * collapses whitespace. The full name is always compared, never the surname
 * alone, because several families share surnames.
 */
export function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Registry order for player lists: by official name, Spanish collation. */
export function byNombreOficial(a: Player, b: Player): number {
  return a.nombreOficial.localeCompare(b.nombreOficial, "es");
}
