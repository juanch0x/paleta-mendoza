# 43: Docs and the fixture skill describe D1

**What to build:** The README and `skills/tournament-fixture/SKILL.md` describe how tournaments and eventos are run on D1 and the admin, with no Sheets steps.

- README: drop the Sheets sections (setup, CSV URLs, `/torneo`, diagnostics) and describe the admin, D1 (preview and production), migrations and backups.
- Rewrite `skills/tournament-fixture/SKILL.md` for D1.
- Decide `scripts/build-regatas-groups.mjs`: delete or mark historical.

**Who:** an agent.

**Blocked by:** 42

**Status:** resolved

- [x] `grep -i "sheet\|planilla\|csv"` over README and skills finds only historical mentions
- [x] The README explains how to create a torneo and an evento in the admin

**Out of scope:**

- The `semi` → `semifinal` rename.

**Notes and constraints:**

- Docs-only PR: "## Scenarios covered" says "None (docs only)".

## Comments
- 2026-12-21 (resolved, PR #78): the README describes running a torneo or evento in the admin (steps, a status table with who edits what, corrections after the finish, public pages) and the D1 databases, migrations and the backup rule (export plus Time Travel bookmark; restore within 7 days on Workers Free, 30 on Paid). The clubs paragraph now says public reads join D1 `clubs`, except the header club mark (`ClubMark.tsx`, still `src/data/clubs.ts`). Misleading "Sheets" comments in four code files were reworded. `scripts/build-regatas-groups.mjs` was deleted (Sheets xlsx builder, unreferenced).
  - Not done: `skills/tournament-fixture/` was never committed (only in the owner's checkout), so it was not rewritten. Pending the owner's decision.
