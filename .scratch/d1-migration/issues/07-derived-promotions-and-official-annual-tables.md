# 07: Derived promotions and official-only annual tables

**What to build:** The player domain follows the ADR before any player data moves to D1, so the import in issue 08 maps one to one and its parity test compares the same code on both sides. Pages stay prerendered and keep reading the JSON files in this issue.

1. **Drop `origen`.** Remove `origen` from `CategoriaOficial` and `PosicionAnual` in `src/domain/player.ts`, from the `jugadores` collection schema in `src/content.config.ts`, and from the 85 files in `src/data/jugadores/` (mechanical). The ADR rejected `source`/`origen`: all data is treated as real.
2. **Derive promotion and demotion.** A pure function compares an entry of the category history with the previous entry by the categories' `sort_order` (issue 06): a lower `sort_order` than the previous one is an ascenso, a higher one is a descenso, the first entry is neither. Category order comes from the `Category` list passed in, not from the hardcoded `CATEGORY_ORDER`; `compareCategories` and `isLowerCategory` take that list (or an order built from it). Unknown category names keep sorting last.
3. **Profile label.** The category changes on the player profile read "Desde el 28/08/2026: de Tercera a Segunda (ascenso)" or "(descenso)", from the derived value. `ORIGEN_LABEL` goes away.
4. **`diagnoseLikelyPromotions`.** `hasPromotionSince` checks for a derived promotion on or after the date, instead of `origen === "ascenso"`.
5. **Annual tables count only the official category.** Remove the playing-up ("categoría inferior") logic from `buildAnnualTables`: a player is listed only in the table of their official category on each tournament's date, and matches played in a higher category count in no annual table. They still show on the tournament page and in the player's profile (`buildPlayerStats` is unchanged). Remove `categoriaInferior` from `AnnualTableRow` and the "(categoría inferior)" note from `/estadisticas`. The promoted-out row (`ascendio`, "(ascendió)", unranked) stays: it lists the player in the category they held on those tournaments' dates, which is the ADR rule. It now uses the derived order.
6. `archive-validation.ts` (`playersNotBelowOfficialCategory`) uses the same category list.

Demotions in annual tables keep today's behavior (a demoted player's earlier rows stay ranked in the higher table); changing that is out of scope.

**Blocked by:** 06

**Status:** resolved

- [ ] No `origen` in the domain types, the collection schema or any player JSON file
- [ ] Pure function for the derived change (ascenso, descenso, none) with unit tests: first entry, promotion, demotion, two categories apart, unknown category
- [ ] `compareCategories`, `isLowerCategory` and every caller take the category list; `CATEGORY_ORDER` is gone
- [ ] Profile shows "(ascenso)" / "(descenso)" from the derived value; tested for the three players with a second category entry (`bautista-latuf`, `gabriel-fernandez`, `isaias-fernandez`)
- [ ] `diagnoseLikelyPromotions` uses the derived promotion; its existing tests pass with the `origen` fixtures rewritten as category order
- [ ] Annual-table tests: a player who plays up appears in no table for that tournament; a player promoted mid-period keeps an unranked "(ascendió)" row in the old category and a ranked row in the new one
- [ ] `/estadisticas` no longer renders "(categoría inferior)"; the build passes and the other pages render the same as before

## Comments

- Implemented in [PR #38](https://github.com/juanch0x/paleta-mendoza/pull/38), which targets `feat/d1`.

Resolved 2026-12-07: PR #38 merged into `feat/d1`. Code-only change; no migrations.
