-- Issue 44: whether `/eventos` and the evento sitemap list an evento. 0 means
-- public by link only (a cuadrangular); 1 means listed.
--
-- Hand-written. drizzle-kit generates a table rebuild for a new CHECK, which
-- other tables' foreign keys point at; one additive ADD COLUMN is safe with
-- the code already deployed, which never names the column. The named column
-- CHECK is the one the schema (and the 0012 snapshot) declares.
--
-- DEFAULT 1: the existing rows (the Núcleo GYE) become listed, and an evento
-- inserted by code that predates the column keeps today's behavior (listed).
-- The admin always sets `listed` explicitly, unticked by default.
ALTER TABLE `unofficial_tournaments` ADD COLUMN `listed` integer DEFAULT 1 NOT NULL
	CONSTRAINT "unofficial_tournaments_listed" CHECK (`listed` IN (0, 1));
