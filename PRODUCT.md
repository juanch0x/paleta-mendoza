# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Operador (admin panel).** The person responsible for a club, usually assigned to one tournament at a time. During play they are at the club with a phone, and load each result as soon as its match ends: many short visits a day, often interrupted. They see only the torneos and eventos assigned to them.

**Admin (admin panel).** The site's owner. Configures everything (clubs, players, operators, torneos, eventos), starts and finishes tournaments, corrects finished ones, and can load results too. Works on a phone or a computer.

**Public.** Players and followers of paleta in Mendoza, mostly older adults on phones, who check fixtures, results and standings.

## Product Purpose

An unofficial site (the footer says "Sitio no oficial") that publishes the fixtures, standings, playoffs, player stats and news of paleta in Mendoza, including the federation's tournaments. The admin panel is where all tournament data is entered; public pages read it directly, with no redeploy.

For the panel, success means that a result is loaded correctly right after its match, by someone who does not use the panel every week, without help.

## Positioning

One place for paleta in Mendoza: a single player registry shared by official federation torneos and unofficial eventos, with only official results counting toward player stats and annual tables.

## Operating Context

- The most used task is running the tournament in progress. Every other section is used too, at a small scale.
- A torneo moves `draft` → `in_progress` → `finished`. Pairs and matches are loaded before it starts; results, delay and notice during play; corrections after it ends (admin only).
- Matches are played one at a time at the host club.
- Some work is seasonal: registering players, clubs and operators happens mostly around the start of a tournament.
- If the operator cannot load a result, the admin does it from a phone.

## Capabilities and Constraints

- One panel at `/admin` for both roles. Permissions come from `can()` (`src/server/access/permissions.ts`); hiding a control is never the check.
- Only one torneo can be in progress at a time. Several eventos can be.
- Admin only: start, finish, back to draft, scoring, operator assignment, clubs, players, operator accounts.
- Operators cannot edit pairs once a tournament is in progress.
- There is no offline mode. A failed save shows an error and keeps what was typed.
- Results are final results per set; point-by-point live scoring is not in the panel.
- Server-rendered Astro on Cloudflare Workers with D1. Screens work with little or no client JavaScript.
- Terminology follows `GLOSSARY.md`. UI copy is in Spanish.

**Undecided or unverified:** no real operator has used the panel during a tournament yet, so the operator scenario above is what the owner expects, not observed behavior.

## Brand Commitments

Name: Paleta Mendoza. Never present the site as the federation's official one. The panel lives on the same site as the public pages.

## Evidence on Hand

- Archived federation tournaments and the player registry, in D1.
- Decisions and their reasons: `.scratch/d1-migration/spec.md` and `docs/adr/`.
- No usage analytics or operator feedback about the panel. Do not invent any.

## Product Principles

1. The tournament in progress comes first.
2. Every visit may be short and interrupted: resume quickly, and never lose what was typed.
3. Say it in words. Controls are visible and labeled, never hidden behind gestures, hover or icons alone.
4. Each role sees only what it can use.
5. Consequential actions (start, finish, delete results) are clearly set apart from everyday ones.

## Accessibility & Inclusion

Assume older adults on phones: large touch targets, readable text sizes, strong contrast, no horizontal scrolling and no meaning carried by color or icon alone.
