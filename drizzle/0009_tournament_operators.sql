CREATE TABLE `tournament_operators` (
	`tournament_id` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`tournament_id`, `user_id`),
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `tournament_operators_user_id_idx` ON `tournament_operators` (`user_id`);