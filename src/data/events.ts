import { z } from "zod";

import { clubs } from "./clubs";

const clubIds = Object.keys(clubs) as [
  keyof typeof clubs,
  ...(keyof typeof clubs)[],
];

const scoringSchema = z
  .object({
    mejorDe: z.number().int().positive(),
    tantos: z.array(z.number().int().positive()),
  })
  .refine(rule => rule.tantos.length === rule.mejorDe, {
    message: "tantos must have one target per set (length equal to mejorDe)",
    path: ["tantos"],
  });

const sourceSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("sheet"),
    parejasUrl: z.url(),
    partidosUrl: z.url(),
    estadoUrl: z.url().optional(),
  }),
  // Reserved: rendering from the static archive is a follow-up delivery.
  z.object({ tipo: z.literal("archivo") }),
]);

export const eventSchema = z.object({
  /** Permanent: it is printed on QR codes. */
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  nombre: z.string().min(1),
  nombreMenu: z.string().min(1),
  club: z.enum(clubIds),
  puntuacion: scoringSchema,
  enMenu: z.boolean(),
  categorias: z.array(z.string().min(1)).min(1),
  fuente: sourceSchema,
});

export const eventRegistrySchema = z
  .array(eventSchema)
  .refine(list => new Set(list.map(event => event.slug)).size === list.length, {
    message: "Event slugs must be unique",
  });

export type EventConfig = z.infer<typeof eventSchema>;

/**
 * CSV URL of one tab of a Google Sheet shared as "anyone with the link can
 * view". Same format as the federation tournament sheets.
 *
 * `headers=1` is required: without it Google guesses how many rows are the
 * header, and can fold every data row into the header, returning one line.
 */
const sheetCsvUrl = (spreadsheetId: string, tab: string) =>
  `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${tab}`;

const NUCLEO_GYE_SHEET_ID = "1j63ZQq5ECdVP3TyLNAaDUl6tiKLXeGzmKciQkhiUGZ4";

/** Versioned event registry. An invalid entry fails the build. */
export const events: readonly EventConfig[] = eventRegistrySchema.parse([
  {
    slug: "nucleo-gye-2026",
    nombre: "Torneo Núcleo GYE",
    nombreMenu: "Núcleo GYE",
    club: "gimnasia-y-esgrima",
    puntuacion: { mejorDe: 1, tantos: [21] },
    enMenu: false,
    categorias: ["Núcleo A", "Núcleo B", "Goma"],
    fuente: {
      tipo: "sheet",
      parejasUrl: sheetCsvUrl(NUCLEO_GYE_SHEET_ID, "parejas"),
      partidosUrl: sheetCsvUrl(NUCLEO_GYE_SHEET_ID, "partidos"),
      estadoUrl: sheetCsvUrl(NUCLEO_GYE_SHEET_ID, "estado"),
    },
  },
]);

export function getEvent(slug: string): EventConfig | undefined {
  return events.find(event => event.slug === slug);
}
