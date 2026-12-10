/**
 * The domain match stage (`fase`) and the D1 `stages` id differ in one
 * value: the domain says `semi`, the ADR and the `stages` table
 * (drizzle/0006_seed_stages.sql) say `semifinal`. The read model maps it
 * until the domain renames it (phase 6).
 */

/** The domain `fase` of a `stages.id`: `semifinal` is `semi`, others are equal. */
export function faseOfStageId(stageId: string): string {
  return stageId === "semifinal" ? "semi" : stageId;
}
