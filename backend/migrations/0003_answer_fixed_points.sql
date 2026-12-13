-- An answer can carry fixed points from the curated sheet. When set, the answer always
-- scores exactly this (and its tier), whatever players pick; when NULL it is scored by
-- rarity as before (prior_count + count).
ALTER TABLE answers ADD COLUMN points INTEGER CHECK (points IN (10, 30, 60, 85, 100));
