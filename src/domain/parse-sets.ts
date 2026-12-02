import type { SetScore } from "./types.js";

const SCORE = /^(\d+)-(\d+)$/;

/**
 * How a match is scored: `mejorDe` is the best-of-N number of sets, and
 * `tantos[i]` is the exact number of points the winner of set i must reach.
 */
export type ScoringRule = {
  mejorDe: number;
  tantos: readonly number[];
};

export const FEDERATION_SCORING_RULE: ScoringRule = {
  mejorDe: 3,
  tantos: [12, 12, 7],
};

type RuleMessages = {
  setCount: (setsToWin: number, mejorDe: number) => string;
  extraSet: string;
  missingSet: string;
};

const GENERIC_MESSAGES: RuleMessages = {
  setCount: (setsToWin, mejorDe) =>
    `Un partido jugado debe tener entre ${setsToWin} y ${mejorDe} sets`,
  extraSet: "No puede haber sets después de definir el partido",
  missingSet: "El partido no tiene suficientes sets para definir ganador",
};

const FEDERATION_MESSAGES: RuleMessages = {
  setCount: () => "Un partido jugado debe tener dos o tres sets",
  extraSet: "Un partido definido en dos sets no puede tener tercer set",
  missingSet: "Un partido empatado en sets debe tener tercer set",
};

/** The single place that ties wording to a rule: federation rule gets its own, others generic. */
function messagesFor(rule: ScoringRule): RuleMessages {
  const isFederation =
    rule.mejorDe === FEDERATION_SCORING_RULE.mejorDe &&
    rule.tantos.join(",") === FEDERATION_SCORING_RULE.tantos.join(",");
  return isFederation ? FEDERATION_MESSAGES : GENERIC_MESSAGES;
}

export function parseSets(value: string, rule: ScoringRule): SetScore[] {
  const tokens = value.trim() === "" ? [] : value.trim().split(/\s+/);
  if (tokens.length === 0) return [];
  if (rule.tantos.length !== rule.mejorDe) {
    throw new Error("La regla de puntuación no coincide con sus tantos");
  }
  const messages = messagesFor(rule);
  const setsToWin = Math.floor(rule.mejorDe / 2) + 1;
  if (tokens.length < setsToWin || tokens.length > rule.mejorDe) {
    throw new Error(messages.setCount(setsToWin, rule.mejorDe));
  }

  const sets = tokens.map((token, index) =>
    parseSet(token, index, rule.tantos[index])
  );
  let winsA = 0;
  let winsB = 0;
  for (let index = 0; index < sets.length; index++) {
    if (index > 0 && Math.max(winsA, winsB) === setsToWin) {
      throw new Error(messages.extraSet);
    }
    if (winnerOf(sets[index]) === "a") winsA++;
    else winsB++;
  }
  if (Math.max(winsA, winsB) < setsToWin)
    throw new Error(messages.missingSet);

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
