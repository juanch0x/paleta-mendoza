// `pnpm freeze` is retired on the D1 branch: it resolved Sheets names against
// the player JSON files, which are gone (D1 holds the player registry). No
// Sheets tournament runs on this branch; the next tournament is entered in D1.
// The rest of the Sheets code, `src/data/freeze.ts` included, is deleted in
// phase 6 of the D1 migration.
process.stderr.write(
  "pnpm freeze está retirado en esta rama: el registro de jugadores vive en D1 y los torneos nuevos se cargan en D1, no desde Google Sheets.\n"
)
process.exit(1)
