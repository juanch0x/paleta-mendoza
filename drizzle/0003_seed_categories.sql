-- The four official categories, highest first. A lower sort_order is a higher
-- category. The gaps leave room for a new category (Elite 0, Quinta 50) as one
-- more migration with one INSERT; existing orders are never renumbered.
-- Names match the category text in the archives; ids equal categorySlug(name).
INSERT INTO `categories` (`id`, `name`, `sort_order`) VALUES
	('primera', 'Primera', 10),
	('segunda', 'Segunda', 20),
	('tercera', 'Tercera', 30),
	('cuarta', 'Cuarta', 40);
