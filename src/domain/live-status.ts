import { formatDelayDuration as formatDelay } from "../utils/tournament-time";
import { codePointLength, stripInvisible } from "./slug";

// The delay and the notice of the tournament in progress (issue 27): a
// whole number of minutes, and a short plain-text notice with the time it
// was last changed. The admin and the assigned operators set them on the
// tournament's "Demora y aviso" screen; the public page shows them. Pure
// and dependency-free: the server validates with it, and the public island
// formats with the same functions.

/** Most code points a notice may have. */
export const NOTICE_MAX_LENGTH = 200;

/** Most minutes a delay may have: ten hours, far beyond any real one. */
export const DELAY_MAX_MINUTES = 600;

/** The time zone the notice time is shown in. */
export const NOTICE_TIME_ZONE = "America/Argentina/Buenos_Aires";

/**
 * The delay and the notice as stored and served: `null` when there is
 * none. `noticeUpdatedAt` is an ISO instant, set only with a notice.
 */
export type LiveStatus = {
  delayMinutes: number | null;
  notice: string | null;
  noticeUpdatedAt: string | null;
};

export const NO_LIVE_STATUS: LiveStatus = {
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
};

export type LiveStatusField = "delay" | "notice";

export type LiveStatusFieldError = {
  field: LiveStatusField;
  message: string;
};

export const LIVE_STATUS_MESSAGES = {
  delayNotWhole:
    "Escribí la demora en minutos, con un número entero. Por ejemplo, 20. Para sacarla, dejala vacía o en 0.",
  delayTooLong: `La demora puede ser de hasta ${DELAY_MAX_MINUTES} minutos.`,
  noticeTooLong: `El aviso puede tener hasta ${NOTICE_MAX_LENGTH} caracteres. Acortalo un poco.`,
} as const;

/** The delay and the notice as typed in the form. */
export type LiveStatusInput = { delay: string; notice: string };

/** The delay and the notice, cleaned: `null` for none. */
export type LiveStatusValues = {
  delayMinutes: number | null;
  notice: string | null;
};

/**
 * The notice as it is saved: invisible characters dropped, every run of
 * spaces or line breaks one space, trimmed. Empty is no notice.
 */
export function cleanNotice(raw: string): string {
  return stripInvisible(raw).replace(/\s+/g, " ").trim();
}

/**
 * Validates the form. The delay: empty or 0 is no delay (`null`); else a
 * whole number of minutes, up to {@link DELAY_MAX_MINUTES} (a negative,
 * decimal or non-numeric value is refused). The notice: up to
 * {@link NOTICE_MAX_LENGTH} code points once cleaned; empty is none.
 */
export function validateLiveStatus(
  input: LiveStatusInput
):
  | { ok: true; value: LiveStatusValues }
  | { ok: false; errors: LiveStatusFieldError[] } {
  const errors: LiveStatusFieldError[] = [];

  const delay = input.delay.trim();
  let delayMinutes: number | null = null;
  if (delay !== "") {
    if (!/^\d+$/.test(delay)) {
      errors.push({
        field: "delay",
        message: LIVE_STATUS_MESSAGES.delayNotWhole,
      });
    } else if (Number(delay) > DELAY_MAX_MINUTES) {
      errors.push({
        field: "delay",
        message: LIVE_STATUS_MESSAGES.delayTooLong,
      });
    } else {
      delayMinutes = Number(delay) || null;
    }
  }

  const notice = cleanNotice(input.notice);
  if (codePointLength(notice) > NOTICE_MAX_LENGTH) {
    errors.push({
      field: "notice",
      message: LIVE_STATUS_MESSAGES.noticeTooLong,
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { delayMinutes, notice: notice || null } };
}

/**
 * When the saved notice was last changed: now for a new or changed text,
 * the stored time for the same text (saving only the delay does not make
 * an old notice look new), none without a notice.
 */
export function noticeUpdatedAt(
  stored: Pick<LiveStatus, "notice" | "noticeUpdatedAt">,
  notice: string | null,
  now: Date
): string | null {
  if (notice === null) return null;
  if (notice === stored.notice && stored.noticeUpdatedAt) {
    return stored.noticeUpdatedAt;
  }
  return now.toISOString();
}

/** "Los partidos vienen con ~20 min de demora". */
export function delaySentence(minutes: number): string {
  return `Los partidos vienen con ~${formatDelay(minutes)} de demora`;
}

/** The time of an ISO instant in Argentina, "15:40"; empty when invalid. */
export function noticeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: NOTICE_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/**
 * The line under the public notice, "Actualizado 15:40"; empty without a
 * readable time.
 */
export function noticeUpdatedLine(updatedAt: string | null): string {
  const time = updatedAt ? noticeTime(updatedAt) : "";
  return time ? `Actualizado ${time}` : "";
}

/** Whether there is anything to show. */
export function hasLiveStatus(
  status: Pick<LiveStatus, "delayMinutes" | "notice"> | undefined
): boolean {
  return Boolean(status && (status.delayMinutes || status.notice));
}

/**
 * The one-line state of the admin's "Demora y aviso" row:
 * "Demora: 20 min · Aviso: Cancha 2 sin luz", or "Sin demora ni aviso".
 */
export function liveStatusSummary(
  status: Pick<LiveStatus, "delayMinutes" | "notice">
): string {
  const parts = [
    ...(status.delayMinutes
      ? [`Demora: ${formatDelay(status.delayMinutes)}`]
      : []),
    ...(status.notice ? [`Aviso: ${status.notice}`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : "Sin demora ni aviso";
}
