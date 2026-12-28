# 25: Tournament lifecycle

**What to build:** The admin starts, finishes and sends back to draft a tournament, each with a confirmation, from the "Acciones del torneo" block on the tournament screen. A tournament in progress becomes public; a draft is not. Changing the scoring in draft deletes loaded results behind a very prominent warning. Decisions: spec "Decisions for the live federation tournament", "Lifecycle" and "Public" (owner, 2026-12-11).

- **"Acciones del torneo" block** (admin only, its own block so hiding it leaves no hole, issue 20 button rule). Each action has a confirmation step that says what will happen.
- **Start** (`draft` → `in_progress`): needs at least one pair and one match; otherwise the button is disabled with the reason ("Falta cargar parejas" / "Falta cargar partidos"). Locks the scoring. If another tournament is in progress, refuse with "Ya hay un torneo en juego: <nombre>. Terminalo o pasalo a borrador antes de empezar este." The partial unique index `tournaments_single_in_progress` already enforces one; map its rejection to the same message (the check and the write can race).
- **Finish** (`in_progress` → `finished`): runs the finish checks (`findFinishProblems` in `src/domain/tournament-finish.ts`: every match has a result, a final per category). On failure, list each problem in plain words and do not finish. On success, clear `delay_minutes`, `notice` and `notice_updated_at` in the same write.
- **Back to draft** (`in_progress` → `draft`): the tournament stops being public (its page and `/api/torneos/<slug>.json` answer 404, and the header dot goes off once issue 28 lands). Loaded results are kept. Assigned operators (issue 26) keep the draft scope.
- **No reopening** of a finished tournament: no action leaves `finished` in phase 4 (issue 30 edits finished tournaments without reopening them).
- **Scoring change in draft deletes every loaded result** of the tournament (sets cleared, matches back to scheduled, `version` bumped). Before saving, a very prominent warning with the count: "Cambiar la puntuación borra los <N> resultados cargados de este torneo. No se puede deshacer." and a confirmation the admin must tick or type. With no results, no warning. This replaces the issue 21 guard that allowed a scoring change only without results.
- **Public reads of the tournament in progress:** today the tournament page, `/torneos` and `/api/torneos/<slug>.json` serve only `finished` (`src/data/repositories/d1.ts`, `src/server/public/tournament-api.ts`). Make them serve `in_progress` too, and keep `draft` a 404. Stats, player profiles and annual tables keep reading only finished tournaments (unchanged).
- Add the lifecycle actions to the permission helper: admin only, never an operator.

**Who:** an agent. No migration. No production step.

**Blocked by:** 24

**Status:** resolved

- [x] Start is disabled with its reason on a draft with no pairs or no matches, and a direct POST is refused
- [x] Starting a draft makes its page and `/api/torneos/<slug>.json` public, and the scoring can no longer be changed
- [x] Starting while another tournament is in progress is refused with the message naming it, also when two starts race (index rejection mapped)
- [x] Finishing with a match without a result or a category without a final lists the problems and leaves the tournament in progress
- [x] Finishing a complete tournament sets `finished` and clears delay and notice
- [x] Back to draft makes the page and endpoint answer 404 and keeps every result
- [x] No action moves a finished tournament to another status
- [x] Changing the scoring of a draft with results shows the warning with the count; confirming deletes all its results; a direct POST without the confirmation is refused
- [x] An operator never sees the "Acciones del torneo" block and gets 403 on every lifecycle endpoint
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen (checked by the owner on a phone on the Worker Preview instead)

**Out of scope:**

- Reopening or editing a finished tournament (30).
- Delay and notice (27), polling and the live dot (28).
- The Sheets-based `/torneo` pages (phase 6).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** Each transition is one conditional update (`WHERE status = <expected>`), so a stale screen cannot apply it twice; D1 specifics stay in the adapter.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-15 (agent, review follow-up on `feat/d1-lifecycle`): finish now also requires a pair and a match (an empty tournament never finishes; "El torneo no tiene parejas/partidos") and a final in every category of the matches as well as of the pairs (the second rule is unreachable under the composite pair FK; kept as defense in depth, not pinned by a repository test because the schema refuses the rows it would need). Start refuses a stored scoring it cannot read. A repeated POST of a transition already done redirects with its notice. A scoring save whose confirmed results were already gone says "puntuación guardada", not "resultados borrados". Back to draft clears the delay and the notice. The role is checked before any read. A match with an undefined side says "Faltan las parejas" and links to its edit page. The in-progress page and JSON use `max-age=10`. Logs: `scoring-cleared slug= deleted= user=`, scoring failures with slug and error kind, and a store refusal with no check problems.
  - **Runbook:** results deleted by a scoring change can be recovered with `wrangler d1 time-travel restore` to a point before the change, within 7 days (it restores the whole database). Before reverting this PR, return any `in_progress` tournament to draft.

- 2026-12-15 (agent, branch `feat/d1-lifecycle`): implemented. The open item is the check by hand on a phone (the last box). Details as built are in the spec, "Lifecycle" ("As built" and "The scoring change with results, as built").
  - **Permissions:** `start-tournament`, `finish-tournament` and `return-tournament-to-draft` in `can()`, admin only through their own `adminOnly` check (not `manageTournaments`), so issue 26 cannot open them to operators by accident; the finished lock refuses all three first. Starting needs `context.fixture` (pair and match counts). `edit-tournament-scoring` no longer refuses a draft with results (`scoringHasResults` is gone).
  - **Data:** `TournamentAdminRepository` gains `inProgress`, `start`, `finish` and `returnToDraft` (one conditional statement each), and `updateScoring` takes `expectedResults` and `updatedBy` and deletes the results in the same batch. The public repository (`PublishedTournamentRepository`, was `FinishedTournamentRepository`) serves `in_progress` too in `summaries`, `summary` and `get`; `list` and `playerSlugs` stay finished-only. `TournamentSummary` gains `inProgress`.
  - **Screens:** the block on the tournament screen (no extra read), three confirmation pages (`LifecycleScreen.astro`), the warning and checkbox on the scoring page, and notices on the tournament screen after each change. Public: "En curso" / "Ver torneo →" on `/torneos`, "Torneo en curso" on the tournament page.
  - **Checked on local D1 with `astro dev`** (curl, not a phone): disabled start with its reason and a refused direct POST; start makes the page and endpoint answer 200; scoring refused in progress; finish lists the missing result and refuses; back to draft makes both answer 404; the scoring change with results is refused without the tick and clears the results with it; start then finish with every result works, and a finished tournament has no block and refuses a start.
- **2026-12-15, resolved:** the owner checked the lifecycle actions on a phone on the Worker Preview and approved them. Merged as PR #59 (99fbcef).
