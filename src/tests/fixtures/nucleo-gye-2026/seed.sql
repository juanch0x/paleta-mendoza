-- Núcleo GYE 2026 as the issue 33 import wrote it to D1, from the sheet
-- snapshot of 2026-12 (the Sheets import code is gone, issue 42): the club,
-- the two registry players the import matched, and the evento. Loaded by
-- src/tests/nucleo-gye-snapshot.test.ts.
INSERT INTO clubs (id, name, logo_path) VALUES ('gimnasia-y-esgrima', 'Gimnasia y Esgrima', '/images/clubs/gimnasia-y-esgrima.png');
--> statement-breakpoint
INSERT INTO players (id, slug, name) VALUES (1, 'lautaro-quiroga', 'Lautaro Quiroga');
--> statement-breakpoint
INSERT INTO players (id, slug, name) VALUES (2, 'rocio-piperno', 'Rocío Piperno');
--> statement-breakpoint
INSERT INTO players (slug, name)
SELECT column1, column2 FROM (VALUES
  ('gemma-moiso', 'Gemma Moiso'),
  ('sol-moran', 'Sol Moran'),
  ('claudia-sibecas', 'Claudia Sibecas'),
  ('uriel-tobares', 'Uriel Tobares'),
  ('ciro-beltran', 'Ciro Beltran'),
  ('angelina-torti', 'Angelina Torti'),
  ('josefina-lopez', 'Josefina Lopez'),
  ('felipe-ricci', 'Felipe Ricci'),
  ('enrique-ricci', 'Enrique Ricci'),
  ('benjamin-yornet', 'Benjamín Yornet'),
  ('felipe-cordoba', 'Felipe Córdoba'),
  ('richard-beltran', 'Richard Beltran'),
  ('francisco-crespo', 'Francisco Crespo'),
  ('bautista-martinez', 'Bautista Martinez'),
  ('matias-sibecas', 'Matías Sibecas'),
  ('mariano-briffi', 'Mariano Briffi'),
  ('mario-yornet', 'Mario Yornet'),
  ('mariano-pelaia', 'Mariano Pelaia'),
  ('matias-briffi', 'Matías Briffi')
)
WHERE NOT EXISTS (SELECT 1 FROM unofficial_tournaments WHERE slug = 'nucleo-gye-2026');
--> statement-breakpoint
INSERT INTO unofficial_tournaments (slug, name, club_id, status, notice)
SELECT 'nucleo-gye-2026', 'Torneo Núcleo GYE', 'gimnasia-y-esgrima', 'finished', '__evento-import-pending__'
WHERE NOT EXISTS (SELECT 1 FROM unofficial_tournaments WHERE slug = 'nucleo-gye-2026');
--> statement-breakpoint
INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order)
SELECT t.id, v.column1, v.column2, v.column3
FROM (VALUES
  ('Núcleo A', '{"bestOf":1,"targets":[21]}', 10),
  ('Núcleo B', '{"bestOf":1,"targets":[21]}', 20),
  ('Goma', '{"bestOf":1,"targets":[21]}', 30)
) AS v, unofficial_tournaments AS t
WHERE t.slug = 'nucleo-gye-2026' AND t.notice = '__evento-import-pending__';
--> statement-breakpoint
INSERT INTO unofficial_pairs (tournament_id, category_id, zone, player_1_id, player_2_id)
SELECT t.id, (SELECT id FROM unofficial_categories WHERE tournament_id = t.id AND name = v.column1), v.column2, (SELECT id FROM players WHERE slug = v.column3), (SELECT id FROM players WHERE slug = v.column4)
FROM (VALUES
  ('Núcleo A', 'A', 'gemma-moiso', 'rocio-piperno'),
  ('Núcleo A', 'A', 'sol-moran', 'claudia-sibecas'),
  ('Núcleo A', 'A', 'uriel-tobares', 'ciro-beltran'),
  ('Núcleo A', 'A', 'angelina-torti', 'josefina-lopez'),
  ('Núcleo B', 'A', 'uriel-tobares', 'felipe-ricci'),
  ('Núcleo B', 'A', 'enrique-ricci', 'sol-moran'),
  ('Núcleo B', 'A', 'benjamin-yornet', 'felipe-cordoba'),
  ('Núcleo B', 'B', 'richard-beltran', 'lautaro-quiroga'),
  ('Núcleo B', 'B', 'francisco-crespo', 'bautista-martinez'),
  ('Núcleo B', 'B', 'matias-sibecas', 'sol-moran'),
  ('Goma', 'A', 'angelina-torti', 'gemma-moiso'),
  ('Goma', 'A', 'richard-beltran', 'sol-moran'),
  ('Goma', 'A', 'josefina-lopez', 'francisco-crespo'),
  ('Goma', 'B', 'ciro-beltran', 'mariano-briffi'),
  ('Goma', 'B', 'felipe-ricci', 'lautaro-quiroga'),
  ('Goma', 'B', 'mario-yornet', 'mariano-pelaia'),
  ('Goma', 'C', 'uriel-tobares', 'lautaro-quiroga'),
  ('Goma', 'C', 'enrique-ricci', 'matias-briffi'),
  ('Goma', 'C', 'benjamin-yornet', 'felipe-cordoba')
) AS v, unofficial_tournaments AS t
WHERE t.slug = 'nucleo-gye-2026' AND t.notice = '__evento-import-pending__';
--> statement-breakpoint
INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, note, sets, side_a_pair_id, side_b_pair_id, version)
SELECT t.id, (SELECT id FROM unofficial_categories WHERE tournament_id = t.id AND name = v.column1), v.column2, v.column3, v.column4, v.column5, v.column6, v.column7, (SELECT id FROM unofficial_pairs WHERE tournament_id = t.id AND category_id = (SELECT id FROM unofficial_categories WHERE tournament_id = t.id AND name = v.column1) AND player_1_id = (SELECT id FROM players WHERE slug = v.column8) AND player_2_id = (SELECT id FROM players WHERE slug = v.column9)), (SELECT id FROM unofficial_pairs WHERE tournament_id = t.id AND category_id = (SELECT id FROM unofficial_categories WHERE tournament_id = t.id AND name = v.column1) AND player_1_id = (SELECT id FROM players WHERE slug = v.column10) AND player_2_id = (SELECT id FROM players WHERE slug = v.column11)), 0
FROM (VALUES
  ('Núcleo B', 'grupo', 1, 'A', '2026-12-04T17:35', NULL, '[[21,13]]', 'uriel-tobares', 'felipe-ricci', 'enrique-ricci', 'sol-moran'),
  ('Goma', 'grupo', 2, 'A', '2026-12-04T19:40', NULL, '[[9,21]]', 'angelina-torti', 'gemma-moiso', 'richard-beltran', 'sol-moran'),
  ('Núcleo A', 'grupo', 3, 'A', '2026-12-04T20:05', NULL, '[[19,21]]', 'gemma-moiso', 'rocio-piperno', 'sol-moran', 'claudia-sibecas'),
  ('Núcleo A', 'grupo', 4, 'A', '2026-12-04T20:30', NULL, '[[18,21]]', 'uriel-tobares', 'ciro-beltran', 'gemma-moiso', 'rocio-piperno'),
  ('Núcleo A', 'grupo', 5, 'A', '2026-12-04T19:15', NULL, '[[14,21]]', 'angelina-torti', 'josefina-lopez', 'gemma-moiso', 'rocio-piperno'),
  ('Goma', 'grupo', 6, 'A', '2026-12-04T18:00', NULL, '[[16,21]]', 'richard-beltran', 'sol-moran', 'josefina-lopez', 'francisco-crespo'),
  ('Núcleo A', 'grupo', 7, 'A', '2026-12-04T18:25', NULL, '[[15,21]]', 'angelina-torti', 'josefina-lopez', 'uriel-tobares', 'ciro-beltran'),
  ('Núcleo A', 'grupo', 8, 'A', '2026-12-04T18:50', NULL, '[[15,21]]', 'angelina-torti', 'josefina-lopez', 'sol-moran', 'claudia-sibecas'),
  ('Goma', 'grupo', 9, 'B', '2026-12-04T20:55', NULL, '[[21,13]]', 'ciro-beltran', 'mariano-briffi', 'felipe-ricci', 'lautaro-quiroga'),
  ('Goma', 'grupo', 10, 'A', '2026-12-04T22:10', NULL, '[[21,20]]', 'angelina-torti', 'gemma-moiso', 'josefina-lopez', 'francisco-crespo'),
  ('Núcleo B', 'grupo', 11, 'A', '2026-12-04T21:45', NULL, '[[6,21]]', 'enrique-ricci', 'sol-moran', 'benjamin-yornet', 'felipe-cordoba'),
  ('Goma', 'grupo', 12, 'B', '2026-12-04T21:20', NULL, '[[19,21]]', 'felipe-ricci', 'lautaro-quiroga', 'mario-yornet', 'mariano-pelaia'),
  ('Núcleo B', 'grupo', 13, 'A', '2026-12-05T10:00', NULL, '[[18,21]]', 'uriel-tobares', 'felipe-ricci', 'benjamin-yornet', 'felipe-cordoba'),
  ('Núcleo B', 'grupo', 14, 'B', '2026-12-05T10:25', NULL, '[[21,16]]', 'richard-beltran', 'lautaro-quiroga', 'francisco-crespo', 'bautista-martinez'),
  ('Goma', 'grupo', 15, 'C', '2026-12-05T10:50', NULL, '[[16,21]]', 'uriel-tobares', 'lautaro-quiroga', 'enrique-ricci', 'matias-briffi'),
  ('Goma', 'grupo', 16, 'C', '2026-12-05T11:15', NULL, '[[11,21]]', 'enrique-ricci', 'matias-briffi', 'benjamin-yornet', 'felipe-cordoba'),
  ('Núcleo B', 'grupo', 17, 'B', '2026-12-05T11:40', NULL, '[[21,13]]', 'richard-beltran', 'lautaro-quiroga', 'matias-sibecas', 'sol-moran'),
  ('Núcleo B', 'grupo', 18, 'B', '2026-12-05T12:05', NULL, '[[21,20]]', 'matias-sibecas', 'sol-moran', 'francisco-crespo', 'bautista-martinez'),
  ('Goma', 'grupo', 19, 'B', '2026-12-05T12:30', NULL, '[[21,4]]', 'ciro-beltran', 'mariano-briffi', 'mario-yornet', 'mariano-pelaia'),
  ('Goma', 'grupo', 20, 'C', '2026-12-05T12:55', NULL, '[[21,19]]', 'uriel-tobares', 'lautaro-quiroga', 'benjamin-yornet', 'felipe-cordoba'),
  ('Núcleo A', 'grupo', 21, 'A', '2026-12-05T13:20', NULL, '[[21,11]]', 'sol-moran', 'claudia-sibecas', 'uriel-tobares', 'ciro-beltran'),
  ('Núcleo A', 'final', 22, 'A', '2026-12-05T16:15', NULL, '[[14,21]]', 'sol-moran', 'claudia-sibecas', 'gemma-moiso', 'rocio-piperno'),
  ('Núcleo B', 'semifinal', 23, 'A', '2026-12-05T14:40', NULL, '[[15,21]]', 'matias-sibecas', 'sol-moran', 'benjamin-yornet', 'felipe-cordoba'),
  ('Núcleo B', 'semifinal', 24, 'A', '2026-12-05T15:05', NULL, '[[11,21]]', 'uriel-tobares', 'felipe-ricci', 'richard-beltran', 'lautaro-quiroga'),
  ('Goma', 'cuartos', 25, 'A', '2026-12-05T15:30', NULL, '[[15,21]]', 'uriel-tobares', 'lautaro-quiroga', 'josefina-lopez', 'francisco-crespo'),
  ('Goma', 'cuartos', 26, 'A', '2026-12-05T15:55', NULL, '[[19,21]]', 'richard-beltran', 'sol-moran', 'mario-yornet', 'mariano-pelaia'),
  ('Goma', 'semifinal', 27, 'A', '2026-12-05T15:25', NULL, '[[21,11]]', 'benjamin-yornet', 'felipe-cordoba', 'mario-yornet', 'mariano-pelaia'),
  ('Goma', 'semifinal', 28, 'A', '2026-12-05T15:50', NULL, '[[21,20]]', 'ciro-beltran', 'mariano-briffi', 'josefina-lopez', 'francisco-crespo'),
  ('Núcleo B', 'final', 29, 'A', '2026-12-05T16:40', NULL, '[[5,21]]', 'benjamin-yornet', 'felipe-cordoba', 'richard-beltran', 'lautaro-quiroga'),
  ('Goma', 'final', 30, 'A', '2026-12-05T17:05', NULL, '[[10,21]]', 'benjamin-yornet', 'felipe-cordoba', 'ciro-beltran', 'mariano-briffi')
) AS v, unofficial_tournaments AS t
WHERE t.slug = 'nucleo-gye-2026' AND t.notice = '__evento-import-pending__';
--> statement-breakpoint
UPDATE unofficial_tournaments SET notice = NULL
WHERE slug = 'nucleo-gye-2026' AND notice = '__evento-import-pending__';
