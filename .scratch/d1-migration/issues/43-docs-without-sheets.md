# 43: Docs and the fixture skill describe D1

**What to build:** The README and `skills/tournament-fixture/SKILL.md` describe how tournaments and eventos are run on D1 and the admin, with no Sheets steps.

- README: drop the Sheets sections (setup, CSV URLs, `/torneo`, diagnostics) and describe the admin, D1 (preview and production), migrations and backups.
- Rewrite `skills/tournament-fixture/SKILL.md` for D1.
- Decide `scripts/build-regatas-groups.mjs`: delete or mark historical.

**Who:** an agent.

**Blocked by:** 42

**Status:** ready-for-agent

- [ ] `grep -i "sheet\|planilla\|csv"` over README and skills finds only historical mentions
- [ ] The README explains how to create a torneo and an evento in the admin

**Out of scope:**

- The `semi` → `semifinal` rename.

**Notes and constraints:**

- Docs-only PR: "## Scenarios covered" says "None (docs only)".

## Comments
