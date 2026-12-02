import type { SetScore } from "./types.js";

const SCORE = /^(\d+)-(\d+)$/;

export type ScoringRule = {
  mejorDe: number;
  tantos: readonly number[];
};

export const FEDERATION_SCORING_RULE: ScoringRule = {
  mejorDe: 3,
  tantos: [12, 12, 7],
};

export function parseSets(value: string, rule: ScoringRule): SetScore[] {
  const tokens = value.trim() === "" ? [] : value.trim().split(/\s+/);
  if (tokens.length === 0) return [];
  if (rule.tantos.length !== rule.mejorDe) {
    throw new Error("La regla de puntuación no coincide con sus tantos");
  }
  const setsToWin = Math.floor(rule.mejorDe / 2) + 1;
  if (tokens.length < setsToWin || tokens.length > rule.mejorDe) {
    if (rule.mejorDe === 3 && rule.tantos.join(",") === "12,12,7")
      throw new Error("Un partido jugado debe tener dos o tres sets");
    throw new Error(
      `Un partido jugado debe tener entre ${setsToWin} y ${rule.mejorDe} sets`
    );
  }

  const sets = tokens.map((token, index) =>
    parseSet(token, index, rule.tantos[index])
  );
  let winsA = 0;
  let winsB = 0;
  for (let index = 0; index < sets.length; index++) {
    if (index > 0 && Math.max(winsA, winsB) === setsToWin) {
      throw new Error(
        rule.mejorDe === 3 && rule.tantos.join(",") === "12,12,7"
          ? "Un partido definido en dos sets no puede tener tercer set"
          : "No puede haber sets después de definir el partido"
      );
    }
    if (winnerOf(sets[index]) === "a") winsA++;
    else winsB++;
  }
  if (Math.max(winsA, winsB) < setsToWin)
    throw new Error(
      rule.mejorDe === 3 && rule.tantos.join(",") === "12,12,7"
        ? "Un partido empatado en sets debe tener tercer set"
        : "El partido no tiene suficientes sets para definir ganador"
    );

  return sets;
}

function parseSet(token: string, index: number, target: number): SetScore {
  const match = SCORE.exec(token);
  if (!match) throw new Error(`Set inválido: ${token}`);

  const score: SetScore = [Number(match[1]), Number(match[2])];

  if (score[0] === score[1] || Math.max(...score) !== target) {
    throw new Error(
      `El set ${index + 1} debe terminar ${target}-N, sin empate`
    );
  }

  return score;
}

function winnerOf([a, b]: SetScore): "a" | "b" {
  return a > b ? "a" : "b";
}
