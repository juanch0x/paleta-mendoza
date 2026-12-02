# 01: The tournament loader takes the scoring rule as a parameter

**What to build:** Prefactor with no behavior change. Result validation stops hardcoding the federation rule. It takes a scoring rule as a parameter, and every federation caller (active tournament, agenda, export, freeze, archive validation, diagnostics) passes the current federation rule explicitly (2 or 3 sets: 12, 12, then 7). This makes tickets 02 and 03 easy changes. See the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

**Suggested agent:** Codex

- [x] Result validation receives the scoring rule from its caller instead of assuming the federation rule
- [x] All federation callers pass the federation rule explicitly; no caller relies on a hidden default
- [x] Every existing test passes with unchanged behavior
- [x] `/torneo`, `/torneo/agenda`, `/torneo/export`, archived tournaments and `pnpm freeze` use the existing federation scoring rule
