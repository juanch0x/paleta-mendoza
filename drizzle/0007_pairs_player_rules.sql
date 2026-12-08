-- Player rules on `pairs` that drizzle-kit cannot express (it splits an
-- expression index on its commas, and has no triggers).
--
-- 1. The unordered player pair is unique per tournament and category, so
--    (A, B) and (B, A) cannot both exist.
CREATE UNIQUE INDEX `pairs_unordered_players_unique` ON `pairs` (
	`tournament_id`,
	`category_id`,
	min(`player_1_id`, `player_2_id`),
	max(`player_1_id`, `player_2_id`)
);
--> statement-breakpoint
-- 2. A player is in at most one pair per tournament and category. A player may
--    play several categories of one tournament. BEFORE triggers run before the
--    unique index, so a reversed duplicate pair is reported by this message.
--    The insert trigger skips the row being written (`IS NOT`, because NEW.id
--    is NULL when the id is assigned), so an upsert of a pair with its own
--    players (`INSERT ... ON CONFLICT(id) DO UPDATE`) is not refused.
CREATE TRIGGER `pairs_one_pair_per_player_insert`
BEFORE INSERT ON `pairs`
WHEN EXISTS (
	SELECT 1 FROM `pairs` AS p
	WHERE p.`id` IS NOT NEW.`id`
		AND p.`tournament_id` = NEW.`tournament_id`
		AND p.`category_id` = NEW.`category_id`
		AND (p.`player_1_id` IN (NEW.`player_1_id`, NEW.`player_2_id`)
			OR p.`player_2_id` IN (NEW.`player_1_id`, NEW.`player_2_id`))
)
BEGIN
	SELECT RAISE(ABORT, 'pairs_one_pair_per_player: a player is already in a pair of this tournament and category');
END;
--> statement-breakpoint
CREATE TRIGGER `pairs_one_pair_per_player_update`
BEFORE UPDATE OF `tournament_id`, `category_id`, `player_1_id`, `player_2_id` ON `pairs`
WHEN EXISTS (
	SELECT 1 FROM `pairs` AS p
	WHERE p.`id` <> OLD.`id`
		AND p.`tournament_id` = NEW.`tournament_id`
		AND p.`category_id` = NEW.`category_id`
		AND (p.`player_1_id` IN (NEW.`player_1_id`, NEW.`player_2_id`)
			OR p.`player_2_id` IN (NEW.`player_1_id`, NEW.`player_2_id`))
)
BEGIN
	SELECT RAISE(ABORT, 'pairs_one_pair_per_player: a player is already in a pair of this tournament and category');
END;
