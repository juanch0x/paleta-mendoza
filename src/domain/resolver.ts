import { parseSets, type ScoringRule } from "./parse-sets.js";
import type {
  InvalidResult,
  Pareja,
  Participante,
  PartidoRaw,
  PartidoResuelto,
  SetScore,
} from "./types.js";

const REFERENCE = /^([GP]):(.+)$/;

export function crearResolver(
  partidos: readonly PartidoRaw[],
  parejas: ReadonlyMap<string, Pareja>,
  scoringRule: ScoringRule
) {
  const byId = new Map(partidos.map(partido => [partido.id, partido]));
  const cache = new Map<string, Participante>();

  function resolve(valor: string, depth = 0): Participante {
    const pareja = parejas.get(valor);
    if (pareja) return { tipo: "pareja", pareja };

    const match = REFERENCE.exec(valor);
    if (!match || depth > 8) return { tipo: "label", label: valor };
    if (cache.has(valor)) return cache.get(valor)!;

    const [, resultType, partidoId] = match;
    const partido = byId.get(partidoId);
    let resolved: Participante;

    if (!partido) {
      resolved = { tipo: "label", label: `⚠ ${valor}` };
    } else {
      const { sets } = interpretarSets(partido.sets, scoringRule);
      const winner = ganadorDe(sets);
      if (!winner) {
        const label = resultType === "G" ? "Ganador" : "Perdedor";
        resolved = {
          tipo: "label",
          label: `${label} ${partido.fase} ${partido.id}`,
        };
      } else {
        const participant =
          (resultType === "G") === (winner === "a")
            ? partido.pareja_a
            : partido.pareja_b;
        resolved = resolve(participant, depth + 1);
      }
    }

    cache.set(valor, resolved);
    return resolved;
  }

  return resolve;
}

export function construirPartidos(
  raws: readonly PartidoRaw[],
  parejas: ReadonlyMap<string, Pareja>,
  scoringRule: ScoringRule
): PartidoResuelto[] {
  const resolve = crearResolver(raws, parejas, scoringRule);

  return raws.map(raw => {
    const { sets, resultadoInvalido } = interpretarSets(raw.sets, scoringRule);
    return {
      id: raw.id,
      categoria: raw.categoria,
      fase: raw.fase,
      ...(raw.zona ? { zona: raw.zona } : {}),
      ...(raw.fecha ? { fecha: raw.fecha } : {}),
      ...(raw.hora ? { hora: raw.hora } : {}),
      ...(raw.nota ? { nota: raw.nota } : {}),
      a: resolve(raw.pareja_a),
      b: resolve(raw.pareja_b),
      sets,
      ...(resultadoInvalido ? { resultadoInvalido } : {}),
    };
  });
}

/**
 * A stored result (`[a, b]` set scores) read under a scoring rule, exactly as
 * a typed result is: the sets when they are valid under `rule`, otherwise no
 * sets and the result flagged as invalid. An evento reads each match under
 * its own category's rule (issue 34).
 */
export function resultUnderScoring(
  sets: readonly SetScore[],
  rule: ScoringRule
): { sets: SetScore[]; resultadoInvalido?: InvalidResult } {
  return interpretarSets(sets.map(([a, b]) => `${a}-${b}`).join(" "), rule);
}

/**
 * A stored result whose category scoring cannot be read: it fails closed. A
 * scored match is flagged as invalid (shown as "Error de carga" and counted
 * by no standing); an unscored one stays pending.
 */
export function resultUnderUnreadableScoring(sets: readonly SetScore[]): {
  sets: SetScore[];
  resultadoInvalido?: InvalidResult;
} {
  if (sets.length === 0) return { sets: [] };
  return {
    sets: [],
    resultadoInvalido: {
      raw: sets.map(([a, b]) => `${a}-${b}`).join(" "),
      reason: "La puntuación de la categoría no es válida",
    },
  };
}

/** A mistyped result must not break the tournament: flag it and move on. */
function interpretarSets(
  raw: string,
  scoringRule: ScoringRule
): { sets: SetScore[]; resultadoInvalido?: InvalidResult } {
  try {
    return { sets: parseSets(raw, scoringRule) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "marcador inválido";
    return { sets: [], resultadoInvalido: { raw: raw.trim(), reason } };
  }
}

function ganadorDe(sets: readonly SetScore[]): "a" | "b" | undefined {
  if (sets.length === 0) return undefined;

  const [setsA, setsB] = sets.reduce(
    ([a, b], [tantosA, tantosB]) =>
      tantosA > tantosB ? [a + 1, b] : [a, b + 1],
    [0, 0]
  );

  return setsA > setsB ? "a" : "b";
}
