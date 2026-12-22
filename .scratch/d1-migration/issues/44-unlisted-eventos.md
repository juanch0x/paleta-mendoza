# 44: Unlisted eventos

**What to build:** A per-evento "Mostrar en la lista de eventos" setting, so small eventos such as a cuadrangular are public by link but not listed. Decision: owner, 2026-12-22 (see spec "Decisions for phase 6").

- **Column:** `unofficial_tournaments.listed` INTEGER NOT NULL, `CHECK (listed IN (0, 1))`. The migration sets the existing rows (the Núcleo GYE) to listed. A new evento created in the admin starts **unlisted** (the checkbox starts unticked).
- **Admin:** a labeled checkbox "Mostrar en la lista de eventos" on the evento create and edit forms, with a short plain hint: "Si no lo marcás, el evento se ve solo con su link." The evento list in the admin says which ones are not listed ("No aparece en la lista"). Same permissions as the other evento fields (admin; operators as issue 38 allows for the evento's details).
- **Public, unlisted evento** (`in_progress` or `finished`):
  - Its page, agenda and JSON work by link, exactly as today.
  - It is not in `/eventos` and not in `sitemap-eventos.xml`.
  - Its pages carry `<meta name="robots" content="noindex">`.
  - Anything else public that enumerates eventos (the header live dot, home or menu, any list endpoint) must not reveal it either. An unlisted evento in progress does not turn on the header live dot.
- **Drafts** stay hidden everywhere, as today.

**Who:** an agent. One additive migration, applied by the agent to the preview and "production" D1 (export backup and Time Travel bookmark first), before the merge.

**Blocked by:** none

**Status:** resolved

- [x] Migration adds `listed` with the CHECK; existing rows become listed; applies cleanly to local D1
- [x] Creating an evento without ticking the box stores it unlisted; ticking it stores it listed; editing toggles it
- [x] `/eventos` and `sitemap-eventos.xml` leave out unlisted eventos and drafts, and keep listed ones in the same order as today
- [x] An unlisted evento's page, agenda and JSON answer 200 by link; its pages carry `noindex`; listed eventos carry no `noindex`
- [x] An unlisted evento in progress does not show in the header live dot or any other public list
- [x] Checkbox labeled, at least 44px target, usable on a phone
- [x] Migration applied to preview and production D1 with a backup and bookmark recorded here; the Worker checked after the merge

**Out of scope:**

- Unlisting federation tournaments.
- Password-protected or private eventos (anyone with the link can see an unlisted one).

**Notes and constraints:**

- The migration must be safe with the code already deployed (additive, with a default), because it is applied before the merge.
- Keep the listing rule a pure, tested function next to the existing evento read code.
- **Editable once finished** (owner, 2026-12-22): the admin can change "Mostrar en la lista de eventos" on a finished evento too, through its own permission (`edit-evento-listing`, admin only, any status) and its own small page (`/admin/eventos/<slug>/lista`). The name, club and the rest of the finished lock stay as they are.
- An unlisted evento's JSON is sent with `X-Robots-Tag: noindex`.
- UI copy in neutral Spanish with vos, plain for older adults; at most one primary button; neutral borders `border-foreground/25`.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-22 (resolved, PR #79, merge bebd61a): `unofficial_tournaments.listed` (migration 0012, hand-written `ADD COLUMN ... DEFAULT 1 NOT NULL` with a named CHECK; drizzle-kit wanted a table rebuild). The listing rule is `isListedEvento` / `eventoRobots` in `src/domain/evento-listing.ts`; `/eventos` and `sitemap-eventos.xml` read only listed eventos; unlisted pages get `noindex` meta and the JSON `X-Robots-Tag: noindex`. Admin: checkbox on create and edit (unticked on create) and `/admin/eventos/<slug>/lista` (`edit-evento-listing`, admin only, any status). The header live dot reads federation tournaments only, so no evento lights it.
  - Migration applied before the merge. Preview: export `.wrangler/backups/backup-paleta-mendoza-preview-20261222-1826.sql`, bookmark `00000077-00000000-00005149-5e2220a7cb0af32a6c040413927c32be`. Production: export `.wrangler/backups/backup-paleta-mendoza-20261222-1826.sql`, bookmark `0000001d-00000000-00005149-157295ee92953028e47537b6969dbb91`; `nucleo-gye-2026` is `listed = 1`.
  - Worker after the merge (Workers build for bebd61a passed): `/eventos/` lists the Núcleo; its page has no robots meta and its JSON no `X-Robots-Tag`; the sitemap lists `/eventos/` and the Núcleo. An unlisted evento was checked on `astro dev` against local D1, not on production (it needs an evento created through the admin).
