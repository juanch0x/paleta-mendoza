CREATE TABLE `matches` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`category_id` text NOT NULL,
	`stage_id` text NOT NULL,
	`number` integer NOT NULL,
	`zone` text,
	`scheduled_at` text,
	`note` text,
	`sets` text,
	`side_a_pair_id` integer,
	`side_b_pair_id` integer,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_by` text,
	`updated_at` text,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`stage_id`) REFERENCES `stages`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`side_a_pair_id`,`tournament_id`,`category_id`) REFERENCES `pairs`(`id`,`tournament_id`,`category_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`side_b_pair_id`,`tournament_id`,`category_id`) REFERENCES `pairs`(`id`,`tournament_id`,`category_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "matches_distinct_sides" CHECK("matches"."side_a_pair_id" <> "matches"."side_b_pair_id"),
	CONSTRAINT "matches_sets_need_sides" CHECK("matches"."sets" IS NULL OR ("matches"."side_a_pair_id" IS NOT NULL AND "matches"."side_b_pair_id" IS NOT NULL)),
	CONSTRAINT "matches_sets_json_array" CHECK("matches"."sets" IS NULL OR (CASE WHEN json_valid("matches"."sets") THEN json_type("matches"."sets") = 'array' ELSE 0 END)),
	CONSTRAINT "matches_scheduled_at" CHECK("matches"."scheduled_at" IS NULL OR strftime('%Y-%m-%dT%H:%M', "matches"."scheduled_at") IS "matches"."scheduled_at"),
	CONSTRAINT "matches_zone" CHECK("matches"."zone" IS NULL OR (length("matches"."zone") = 1 AND "matches"."zone" GLOB '[A-Z0-9]')),
	CONSTRAINT "matches_grupo_has_zone" CHECK("matches"."stage_id" <> 'grupo' OR "matches"."zone" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `matches_tournament_number_unique` ON `matches` (`tournament_id`,`number`);--> statement-breakpoint
CREATE INDEX `matches_tournament_scheduled_at_idx` ON `matches` (`tournament_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `matches_tournament_category_stage_idx` ON `matches` (`tournament_id`,`category_id`,`stage_id`);--> statement-breakpoint
CREATE INDEX `matches_side_a_pair_id_idx` ON `matches` (`side_a_pair_id`);--> statement-breakpoint
CREATE INDEX `matches_side_b_pair_id_idx` ON `matches` (`side_b_pair_id`);--> statement-breakpoint
CREATE TABLE `pairs` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`category_id` text NOT NULL,
	`zone` text,
	`player_1_id` integer NOT NULL,
	`player_2_id` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_1_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_2_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "pairs_distinct_players" CHECK("pairs"."player_1_id" <> "pairs"."player_2_id"),
	CONSTRAINT "pairs_zone" CHECK("pairs"."zone" IS NULL OR (length("pairs"."zone") = 1 AND "pairs"."zone" GLOB '[A-Z0-9]'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pairs_id_tournament_category_unique` ON `pairs` (`id`,`tournament_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `pairs_tournament_category_zone_idx` ON `pairs` (`tournament_id`,`category_id`,`zone`);--> statement-breakpoint
CREATE INDEX `pairs_player_1_id_idx` ON `pairs` (`player_1_id`);--> statement-breakpoint
CREATE INDEX `pairs_player_2_id_idx` ON `pairs` (`player_2_id`);--> statement-breakpoint
CREATE TABLE `stages` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stages_sort_order_unique` ON `stages` (`sort_order`);--> statement-breakpoint
CREATE TABLE `tournaments` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`club_id` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`scoring` text DEFAULT '{"bestOf":3,"targets":[12,12,7]}' NOT NULL,
	`delay_minutes` integer,
	`notice` text,
	`notice_updated_at` text,
	FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournaments_status" CHECK("tournaments"."status" IN ('draft', 'in_progress', 'finished')),
	CONSTRAINT "tournaments_scoring_json" CHECK(CASE WHEN json_valid("tournaments"."scoring") THEN json_type("tournaments"."scoring") = 'object' ELSE 0 END),
	CONSTRAINT "tournaments_delay_minutes" CHECK("tournaments"."delay_minutes" IS NULL OR (typeof("tournaments"."delay_minutes") = 'integer' AND "tournaments"."delay_minutes" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournaments_slug_unique` ON `tournaments` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `tournaments_single_in_progress` ON `tournaments` (`status`) WHERE status = 'in_progress';--> statement-breakpoint
CREATE INDEX `tournaments_club_id_idx` ON `tournaments` (`club_id`);