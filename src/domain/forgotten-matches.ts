// Which matches of a tournament someone forgot to load. The order decides,
// not the clock: matches often start an hour or two late and no start or
// end time is stored, but there is one court and matches are played one at
// a time, so a result proves that every match before it was played.

/** A match as the rule sees it. */
export type OrderedMatch = {
  id: number;
  /** `YYYY-MM-DDTHH:MM`, Mendoza local time; `null`: no date. */
  scheduledAt: string | null;
  sets: readonly unknown[] | null;
};

/** Whether the match has a result: at least one set (`[]` is none). */
export const hasResult = (match: Pick<OrderedMatch, "sets">) =>
  (match.sets?.length ?? 0) > 0;

/**
 * The ids of the forgotten matches: without a result, and either their day
 * is before `today` (`YYYY-MM-DD` in Mendoza, `mendozaToday`) or a match at
 * a later day and time already has one, whatever its category. A match with
 * no date is never forgotten, and its result says nothing about the others.
 * `matches` must be every match of the tournament, never a filtered list: a
 * missing one could hide the result that decides. Pure.
 */
export function forgottenMatches(
  matches: readonly OrderedMatch[],
  today: string
): ReadonlySet<number> {
  let lastPlayed = "";
  for (const match of matches)
    if (hasResult(match) && match.scheduledAt && match.scheduledAt > lastPlayed)
      lastPlayed = match.scheduledAt;
  return new Set(
    matches
      .filter(
        match =>
          !hasResult(match) &&
          match.scheduledAt !== null &&
          (match.scheduledAt.slice(0, 10) < today ||
            match.scheduledAt < lastPlayed)
      )
      .map(match => match.id)
  );
}
