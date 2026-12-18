-- The unordered player pair is unique per evento and category, so (A, B) and
-- (B, A) cannot both exist. drizzle-kit cannot express this expression index
-- (it splits it on its commas), as in `0007_pairs_player_rules.sql`.
--
-- Unlike `pairs`, there is no one-pair-per-player-per-category trigger: in an
-- evento a player may be in several pairs of one category (owner,
-- 2026-12-18; Núcleo GYE had Sol Moran in two Núcleo B pairs).
CREATE UNIQUE INDEX `unofficial_pairs_unordered_players_unique` ON `unofficial_pairs` (
	`tournament_id`,
	`category_id`,
	min(`player_1_id`, `player_2_id`),
	max(`player_1_id`, `player_2_id`)
);
