import { z } from "astro/zod";

import { listStaticCategories } from "./repositories/static.js";

/** A calendar date as `YYYY-MM-DD`, compared as text. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, {
    error: "La fecha debe tener formato AAAA-MM-DD.",
  })
  .refine(
    value => {
      const date = new Date(`${value}T00:00:00Z`);
      return (
        !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
      );
    },
    { error: "La fecha no existe." }
  );

const categoryNames = listStaticCategories().map(category => category.name);

/**
 * A player registry record, as stored in `src/data/jugadores/<id>.json`.
 * Category names must be official categories (the static category list), so
 * a typo fails the build instead of dropping the player from annual tables.
 */
export const playerSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    error: "El id debe ser un slug.",
  }),
  nombreOficial: z.string().trim().min(1),
  // Other names the player appears under in tournament sheets, so a
  // freeze still resolves them to this id.
  alias: z.array(z.string().trim().min(1)).optional(),
  // Official category history. The category in effect on a date is the
  // latest entry whose `desde` is on or before it.
  categorias: z
    .array(
      z.strictObject({
        desde: isoDate,
        categoria: z.string().refine(name => categoryNames.includes(name), {
          error: `La categoría no es oficial. Las categorías oficiales son: ${categoryNames.join(", ")}.`,
        }),
      })
    )
    .refine(
      entries =>
        new Set(entries.map(entry => entry.desde)).size === entries.length,
      { error: "Hay más de una categoría desde la misma fecha." }
    )
    .optional(),
  // One position per year.
  posiciones: z
    .array(
      z.strictObject({
        anio: z.number().int().min(2000).max(2100),
        posicion: z.enum(["delantero", "zaguero"]),
      })
    )
    .refine(
      entries =>
        new Set(entries.map(entry => entry.anio)).size === entries.length,
      { error: "Hay más de una posición para el mismo año." }
    )
    .optional(),
});
