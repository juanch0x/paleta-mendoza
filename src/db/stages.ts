/**
 * The domain match stage (`fase`) and the D1 `stages` id differ in one
 * value: the sheets and the domain say `semi`, the ADR and the `stages`
 * table (drizzle/0006_seed_stages.sql) say `semifinal`. The evento import
 * (issue 33) maps one way and the read model the other, until the domain
 * renames it (phase 6).
 */
const STAGE_ID_BY_FASE: Readonly<Record<string, string>> = {
  grupo: "grupo",
  repechaje: "repechaje",
  cuartos: "cuartos",
  semi: "semifinal",
  final: "final",
};

/** The `stages.id` of a domain `fase`, or `undefined` when it has none. */
export function stageIdOfFase(fase: string): string | undefined {
  return Object.hasOwn(STAGE_ID_BY_FASE, fase)
    ? STAGE_ID_BY_FASE[fase]
    : undefined;
}

/**
 * The domain `fase` of a `stages.id`: `semifinal` is `semi`, others are
 * equal. The domain says `semi`; the ADR and the `stages` table
 * (drizzle/0006_seed_stages.sql) say `semifinal`. The read model maps it
 * until the domain renames it (phase 6).
 */
export function faseOfStageId(stageId: string): string {
  return stageId === "semifinal" ? "semi" : stageId;
}
