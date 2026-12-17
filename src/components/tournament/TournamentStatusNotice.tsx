import type { TournamentStatus } from "../../data/csv";
import {
  delaySentence,
  hasLiveStatus,
  noticeUpdatedLine,
  type LiveStatus,
} from "../../domain/live-status";
import { formatDelayDuration } from "../../utils/tournament-time";

// The operational notice at the top of a tournament page: the delay, and a
// message for the players. Two sources:
// - `status`: the Sheets tournament's "estado" tab. Shown only with a
//   delay; a message on its own is a standalone announcement, not shown.
// - `live`: the D1 tournament in progress (issue 27), set on the admin's
//   "Demora y aviso" screen. Shown when there is a delay, a notice or
//   both, in large plain text; the notice is user text, always rendered as
//   text, never as HTML, with "Actualizado HH:MM" under it, small and
//   muted like the Sheets "Actualizado" line.
// Both share the box (no top separator) and the approved attendance
// advice under a delay.

const BOX =
  "border-accent bg-accent/5 mt-8 rounded-r-xl border-l-4 px-4 py-3 sm:px-5";

/** The approved advice under a delay: the schedule still holds. */
const ATTENDANCE = "Las parejas deben presentarse a su horario programado.";
const ARRIVE_EARLY =
  "Se sugiere presentarse 15 min antes del horario programado.";

function LiveNotice({ live }: { live: LiveStatus }) {
  if (!hasLiveStatus(live)) return null;
  return (
    <aside className={BOX} role="status" aria-live="polite">
      {live.delayMinutes ? (
        <>
          <p className="text-xl font-bold sm:text-2xl">
            {delaySentence(live.delayMinutes)}
          </p>
          <p className="text-foreground/80 mt-1 text-base">{ATTENDANCE}</p>
          <p className="text-foreground/55 mt-2 text-sm">{ARRIVE_EARLY}</p>
        </>
      ) : null}
      {live.notice ? (
        <p
          className={`text-lg break-words sm:text-xl ${live.delayMinutes ? "mt-4" : ""}`}
        >
          {live.notice}
        </p>
      ) : null}
      {live.notice && noticeUpdatedLine(live.noticeUpdatedAt) ? (
        <p className="text-foreground/65 mt-3 text-xs">
          {noticeUpdatedLine(live.noticeUpdatedAt)}
        </p>
      ) : null}
    </aside>
  );
}

export default function TournamentStatusNotice({
  status,
  live,
}: {
  status?: TournamentStatus;
  live?: LiveStatus;
}) {
  if (live) return <LiveNotice live={live} />;
  if (!status?.delayMinutes) return null;

  return (
    <aside className={`${BOX} text-sm`} role="status" aria-live="polite">
      {status.delayMinutes && (
        <>
          <p className="text-accent text-xs font-bold tracking-wide uppercase">
            Demora estimada: {formatDelayDuration(status.delayMinutes)}
          </p>
          <p className="text-foreground/80 mt-1">{ATTENDANCE}</p>
          <p className="text-foreground/55 mt-2 text-xs">{ARRIVE_EARLY}</p>
        </>
      )}
      {status.importantMessage && (
        <p
          className={
            status.delayMinutes ? "text-foreground/80 mt-2" : "font-semibold"
          }
        >
          {status.importantMessage}
        </p>
      )}
      {status.updatedAt && (
        <p className="text-foreground/65 mt-3 text-xs">
          Actualizado: {status.updatedAt}
        </p>
      )}
    </aside>
  );
}
