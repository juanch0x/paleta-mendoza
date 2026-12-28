CREATE TABLE `player_categories` (
	`player_id` integer NOT NULL,
	`since` text NOT NULL,
	`category_id` text NOT NULL,
	PRIMARY KEY(`player_id`, `since`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "player_categories_since_date" CHECK("player_categories"."since" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("player_categories"."since") IS "player_categories"."since")
);
--> statement-breakpoint
CREATE TABLE `player_positions` (
	`player_id` integer NOT NULL,
	`year` integer NOT NULL,
	`position` text NOT NULL,
	PRIMARY KEY(`player_id`, `year`),
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "player_positions_position" CHECK("player_positions"."position" IN ('delantero', 'zaguero'))
);
--> statement-breakpoint
CREATE TABLE `players` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`club_id` text,
	FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_slug_unique` ON `players` (`slug`);