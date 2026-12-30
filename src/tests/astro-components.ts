import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import type { ViteUserConfig } from "vitest/config";

type Plugin = NonNullable<ViteUserConfig["plugins"]>[number];

const TRANSITIONS = "\0astro:transitions";

/**
 * Lets a test import an `.astro` component and render its real markup with
 * Astro's Container API. Vitest 3 runs on Vite 6 and cannot load Astro 7's
 * own Vite 8 config, so this compiles the components with Astro's compiler.
 * Bundled `<script>` blocks are left out: a test runs the module they
 * import, not the bundle. An imported `.svg` renders as its own markup, as
 * Astro does, so a test sees the icons where the page has them. Of
 * Astro's own `astro:transitions` there is only a router that draws nothing.
 */
export function astroComponents(): Plugin {
  const astro = createRequire(realpathSync("node_modules/astro/package.json"));
  return {
    name: "test-astro-components",
    enforce: "pre",
    resolveId(id: string) {
      if (id === "astro:transitions") return TRANSITIONS;
    },
    async load(id: string) {
      if (id === TRANSITIONS)
        return `import { createComponent } from "astro/runtime/server/index.js";
export const ClientRouter = createComponent(() => "");`;
      if (!id.endsWith(".svg")) return;
      const svg = await readFile(id, "utf8");
      return `import { createComponent, render, spreadAttributes, unescapeHTML } from "astro/runtime/server/index.js";
const [, inner] = ${JSON.stringify(svg)}.match(/<svg[^>]*>([\\s\\S]*)<\\/svg>/);
export default createComponent((_, props) => render\`<svg\${spreadAttributes(props)}>\${unescapeHTML(inner)}</svg>\`);`;
    },
    async transform(source: string, id: string) {
      if (!id.endsWith(".astro")) return;
      const { transform } = await import(
        pathToFileURL(astro.resolve("@astrojs/compiler-rs")).href
      );
      const { code } = await transform(
        source.replace(/<script>[\s\S]*?<\/script>/g, ""),
        {
          filename: id,
          internalURL: "astro/runtime/server/index.js",
          resolvePath: async (path: string) => path,
        }
      );
      const { outputText } = ts.transpileModule(code, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ESNext,
        },
      });
      return { code: outputText };
    },
  };
}
