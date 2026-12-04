import { readFileSync } from "node:fs";
import { parse, type ParseError } from "jsonc-parser";
import { describe, expect, it } from "vitest";

type D1Binding = {
  binding: string;
  database_name: string;
  database_id: string;
};

type WranglerConfig = {
  vars?: Record<string, unknown>;
  d1_databases?: D1Binding[];
  previews?: { vars?: Record<string, unknown>; d1_databases?: D1Binding[] };
};

function readWranglerConfig(file: string): WranglerConfig {
  const errors: ParseError[] = [];
  const text = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const config = parse(text, errors, { allowTrailingComma: true });
  expect(errors).toEqual([]);
  return config as WranglerConfig;
}

function dbBinding(bindings: D1Binding[] | undefined): D1Binding {
  const db = bindings?.find(binding => binding.binding === "DB");
  expect(db).toBeDefined();
  return db as D1Binding;
}

describe("D1 bindings in the Wrangler configs", () => {
  const main = readWranglerConfig("wrangler.jsonc");
  const previewDb = readWranglerConfig("wrangler.preview-db.jsonc");

  const production = dbBinding(main.d1_databases);
  const previews = dbBinding(main.previews?.d1_databases);
  const previewMigrations = dbBinding(previewDb.d1_databases);

  it("binds production DB to the paleta-mendoza database", () => {
    expect(production.database_name).toBe("paleta-mendoza");
  });

  it("binds Worker Previews DB to the paleta-mendoza-preview database", () => {
    expect(previews.database_name).toBe("paleta-mendoza-preview");
  });

  it("migrates and seeds the same preview database that Previews bind", () => {
    expect(previewMigrations.database_name).toBe("paleta-mendoza-preview");
    expect(previewMigrations.database_id).toBe(previews.database_id);
  });

  it("never points a preview binding at the production database", () => {
    expect(previews.database_id).not.toBe(production.database_id);
    expect(previewMigrations.database_id).not.toBe(production.database_id);
  });
});

describe("Access variables in the Wrangler config", () => {
  const main = readWranglerConfig("wrangler.jsonc");
  const scopes = Object.entries({
    production: main.vars,
    previews: main.previews?.vars,
  });

  // Previews do not inherit top-level vars: without their own copy the admin
  // would answer 503 on every Preview.
  it.each(scopes)(
    "declares ACCESS_TEAM_DOMAIN and ACCESS_AUD for %s",
    (_scope, vars) => {
      expect(vars).toHaveProperty("ACCESS_TEAM_DOMAIN");
      expect(vars).toHaveProperty("ACCESS_AUD");
    }
  );

  // The dev-only bypass must never reach a deployed Worker.
  it.each(scopes)(
    "never sets ACCESS_DEV_BYPASS_EMAIL for %s",
    (_scope, vars) => {
      expect(vars ?? {}).not.toHaveProperty("ACCESS_DEV_BYPASS_EMAIL");
    }
  );
});
