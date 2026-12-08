-- The match stages (fases), in tournament order. A lower sort_order comes
-- earlier. The gaps leave room for a new stage between two others as one more
-- migration with one INSERT; existing orders are never renumbered. Ids and
-- names stay in Spanish (GLOSSARY naming rule).
INSERT INTO `stages` (`id`, `name`, `sort_order`) VALUES
	('grupo', 'Grupo', 10),
	('repechaje', 'Repechaje', 20),
	('cuartos', 'Cuartos de final', 30),
	('semifinal', 'Semifinal', 40),
	('final', 'Final', 50);
