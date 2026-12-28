import { describe, expect, it } from "vitest";

import { parseOperatorIds } from "./d1";

describe("parseOperatorIds (the assigned operators of a tournament read)", () => {
  it.each([
    ["an empty array", "[]", []],
    ["one id", '["a"]', ["a"]],
    ["a null (json_group_array of no rows joined)", "[null]", []],
    ["an object", "{}", []],
    ["text that is not JSON", "not json", []],
    ["null", null, []],
    ["undefined", undefined, []],
    ["a number", 3, []],
    [
      "a mixed array, keeping only the strings",
      '["a", 1, null, {}, "b"]',
      ["a", "b"],
    ],
  ] as const)("reads %s as %j, failing closed", (_, stored, ids) => {
    expect(parseOperatorIds(stored)).toEqual(ids);
  });
});
