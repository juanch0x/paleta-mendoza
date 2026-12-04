CREATE TABLE `admins` (
	`email` text PRIMARY KEY NOT NULL,
	CONSTRAINT "admins_email_normalized" CHECK("admins"."email" = lower(trim("admins"."email")) AND "admins"."email" LIKE '%_@_%')
);
