import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, it } from "vitest";

import TextField from "./TextField.astro";

// Safari on an iPhone ignores the width of a date field with its native look.
it.each([
  ["date", true],
  ["time", true],
  ["datetime-local", true],
  ["text", false],
] as const)("draws a %s field with our own look: %s", async (type, own) => {
  const container = await AstroContainer.create();
  const html = await container.renderToString(TextField, {
    props: { name: "when", label: "Día y hora", type },
  });

  expect(/<input[^>]*class="[^"]*appearance-none/.test(html)).toBe(own);
});
