CREATE TABLE `unofficial_categories` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`name` text NOT NULL,
	`scoring` text NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `unofficial_tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unofficial_categories_scoring_json" CHECK(CASE WHEN json_valid("unofficial_categories"."scoring") THEN json_type("unofficial_categories"."scoring") = 'object' ELSE 0 END)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unofficial_categories_tournament_name_unique` ON `unofficial_categories` (`tournament_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `unofficial_categories_id_tournament_unique` ON `unofficial_categories` (`id`,`tournament_id`);--> statement-breakpoint
CREATE TABLE `unofficial_matches` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`category_id` integer NOT NULL,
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
	FOREIGN KEY (`tournament_id`) REFERENCES `unofficial_tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`stage_id`) REFERENCES `stages`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`,`tournament_id`) REFERENCES `unofficial_categories`(`id`,`tournament_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`side_a_pair_id`,`tournament_id`,`category_id`) REFERENCES `unofficial_pairs`(`id`,`tournament_id`,`category_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`side_b_pair_id`,`tournament_id`,`category_id`) REFERENCES `unofficial_pairs`(`id`,`tournament_id`,`category_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unofficial_matches_distinct_sides" CHECK("unofficial_matches"."side_a_pair_id" <> "unofficial_matches"."side_b_pair_id"),
	CONSTRAINT "unofficial_matches_sets_need_sides" CHECK("unofficial_matches"."sets" IS NULL OR ("unofficial_matches"."side_a_pair_id" IS NOT NULL AND "unofficial_matches"."side_b_pair_id" IS NOT NULL)),
	CONSTRAINT "unofficial_matches_sets_json_array" CHECK("unofficial_matches"."sets" IS NULL OR (CASE WHEN json_valid("unofficial_matches"."sets") THEN json_type("unofficial_matches"."sets") = 'array' ELSE 0 END)),
	CONSTRAINT "unofficial_matches_scheduled_at" CHECK("unofficial_matches"."scheduled_at" IS NULL OR strftime('%Y-%m-%dT%H:%M', "unofficial_matches"."scheduled_at") IS "unofficial_matches"."scheduled_at"),
	CONSTRAINT "unofficial_matches_zone" CHECK("unofficial_matches"."zone" IS NULL OR (length("unofficial_matches"."zone") = 1 AND "unofficial_matches"."zone" GLOB '[A-Z0-9]')),
	CONSTRAINT "unofficial_matches_grupo_has_zone" CHECK("unofficial_matches"."stage_id" <> 'grupo' OR "unofficial_matches"."zone" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unofficial_matches_tournament_number_unique` ON `unofficial_matches` (`tournament_id`,`number`);--> statement-breakpoint
CREATE INDEX `unofficial_matches_tournament_scheduled_at_idx` ON `unofficial_matches` (`tournament_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `unofficial_matches_tournament_category_stage_idx` ON `unofficial_matches` (`tournament_id`,`category_id`,`stage_id`);--> statement-breakpoint
CREATE INDEX `unofficial_matches_side_a_pair_id_idx` ON `unofficial_matches` (`side_a_pair_id`);--> statement-breakpoint
CREATE INDEX `unofficial_matches_side_b_pair_id_idx` ON `unofficial_matches` (`side_b_pair_id`);--> statement-breakpoint
CREATE TABLE `unofficial_pairs` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`category_id` integer NOT NULL,
	`zone` text,
	`player_1_id` integer NOT NULL,
	`player_2_id` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `unofficial_tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_1_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_2_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`,`tournament_id`) REFERENCES `unofficial_categories`(`id`,`tournament_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unofficial_pairs_distinct_players" CHECK("unofficial_pairs"."player_1_id" <> "unofficial_pairs"."player_2_id"),
	CONSTRAINT "unofficial_pairs_zone" CHECK("unofficial_pairs"."zone" IS NULL OR (length("unofficial_pairs"."zone") = 1 AND "unofficial_pairs"."zone" GLOB '[A-Z0-9]'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unofficial_pairs_id_tournament_category_unique` ON `unofficial_pairs` (`id`,`tournament_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `unofficial_pairs_tournament_category_zone_idx` ON `unofficial_pairs` (`tournament_id`,`category_id`,`zone`);--> statement-breakpoint
CREATE INDEX `unofficial_pairs_player_1_id_idx` ON `unofficial_pairs` (`player_1_id`);--> statement-breakpoint
CREATE INDEX `unofficial_pairs_player_2_id_idx` ON `unofficial_pairs` (`player_2_id`);--> statement-breakpoint
CREATE TABLE `unofficial_tournament_operators` (
	`tournament_id` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`tournament_id`, `user_id`),
	FOREIGN KEY (`tournament_id`) REFERENCES `unofficial_tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `unofficial_tournament_operators_user_id_idx` ON `unofficial_tournament_operators` (`user_id`);--> statement-breakpoint
CREATE TABLE `unofficial_tournaments` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`club_id` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`delay_minutes` integer,
	`notice` text,
	`notice_updated_at` text,
	FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unofficial_tournaments_status" CHECK("unofficial_tournaments"."status" IN ('draft', 'in_progress', 'finished')),
	CONSTRAINT "unofficial_tournaments_delay_minutes" CHECK("unofficial_tournaments"."delay_minutes" IS NULL OR (typeof("unofficial_tournaments"."delay_minutes") = 'integer' AND "unofficial_tournaments"."delay_minutes" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unofficial_tournaments_slug_unique` ON `unofficial_tournaments` (`slug`);--> statement-breakpoint
CREATE INDEX `unofficial_tournaments_club_id_idx` ON `unofficial_tournaments` (`club_id`);