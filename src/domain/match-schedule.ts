// When a match is played, as `matches.scheduled_at` stores it:
// `YYYY-MM-DDTHH:MM`, Mendoza local time (no zone, no seconds). Pure
// helpers to split it into a day and a time and to name the day in plain
// Spanish. The weekday is computed from the calendar date alone (UTC
// arithmetic on Y-M-D), so the server's time zone never shifts a day.

const WEEKDAYS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
] as const;

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The years a match date may have. Anything else is a typing mistake, and
 * it keeps `Date.UTC` away from years 0 to 99, which it maps to 1900-1999.
 */
const MIN_YEAR = 2000;
const MAX_YEAR = 2099;
const TIME = /^(\d{2}):(\d{2})$/;

/** The parts of a real calendar date `YYYY-MM-DD`, or `undefined`. */
function dateParts(
  day: string
): { year: number; month: number; date: number } | undefined {
  const match = DAY.exec(day);
  if (!match) return undefined;
  const [year, month, date] = match.slice(1).map(Number);
  if (year < MIN_YEAR || year > MAX_YEAR) return undefined;
  const utc = new Date(Date.UTC(year, month - 1, date));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== date
  )
    return undefined;
  return { year, month, date };
}

/** Whether `day` is a real date written `YYYY-MM-DD`, in 2000 to 2099. */
export const isRealDay = (day: string) => dateParts(day) !== undefined;

/** Whether `time` is a real time of day written `HH:MM` (00:00 to 23:59). */
export function isRealTime(time: string): boolean {
  const match = TIME.exec(time);
  return match !== null && Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

/** The day of a stored `scheduled_at` (`YYYY-MM-DD`), or `undefined`. */
export const dayOf = (scheduledAt: string | null) =>
  scheduledAt ? scheduledAt.slice(0, 10) : undefined;

/** The time of a stored `scheduled_at` (`HH:MM`), or `undefined`. */
export const timeOf = (scheduledAt: string | null) =>
  scheduledAt ? scheduledAt.slice(11, 16) : undefined;

/** A day as a heading: "Sábado 13 de diciembre". */
export function dayHeading(day: string): string {
  const parts = dateParts(day);
  if (!parts) return day;
  const weekday =
    WEEKDAYS[
      new Date(Date.UTC(parts.year, parts.month - 1, parts.date)).getUTCDay()
    ];
  return `${weekday} ${parts.date} de ${MONTHS[parts.month - 1]}`;
}

/** A day as a filter button: "Sábado 13/12". */
export function dayButtonLabel(day: string): string {
  const parts = dateParts(day);
  if (!parts) return day;
  const weekday =
    WEEKDAYS[
      new Date(Date.UTC(parts.year, parts.month - 1, parts.date)).getUTCDay()
    ];
  return `${weekday} ${parts.date}/${parts.month}`;
}

const SHORT_WEEKDAYS = [
  "Dom",
  "Lun",
  "Mar",
  "Mié",
  "Jue",
  "Vie",
  "Sáb",
] as const;

/** A day as a chip of the day strip: "Mié" over "7/10". */
export function dayChipParts(day: string): { weekday: string; date: string } {
  const parts = dateParts(day);
  if (!parts) return { weekday: "", date: day };
  const weekday =
    SHORT_WEEKDAYS[
      new Date(Date.UTC(parts.year, parts.month - 1, parts.date)).getUTCDay()
    ];
  return { weekday, date: `${parts.date}/${parts.month}` };
}

/** A day in a compact header: "Vie 18 dic". */
export function dayShort(day: string): string {
  const parts = dateParts(day);
  if (!parts) return day;
  const { weekday } = dayChipParts(day);
  return `${weekday} ${parts.date} ${MONTHS[parts.month - 1].slice(0, 3)}`;
}

/** Mendoza's offset from UTC: always 3 hours behind (no daylight saving). */
const MENDOZA_OFFSET_MS = -3 * 60 * 60 * 1000;

/**
 * Today's date in Mendoza (`YYYY-MM-DD`) at the instant `now`. The Worker
 * runs in UTC, so between 21:00 and midnight in Mendoza UTC is already
 * tomorrow: the day is computed from the shifted instant, never from the
 * server's clock as is.
 */
export const mendozaToday = (now: Date = new Date()) =>
  mendozaNow(now).slice(0, 10);

/**
 * Mendoza's local date and time at the instant `now`, written as
 * `matches.scheduled_at` stores it (`YYYY-MM-DDTHH:MM`), so the two compare
 * as strings.
 */
export function mendozaNow(now: Date = new Date()): string {
  return new Date(now.getTime() + MENDOZA_OFFSET_MS).toISOString().slice(0, 16);
}
