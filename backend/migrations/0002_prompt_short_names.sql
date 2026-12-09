-- Prompts whose answers are names (schools, people) can opt into short-name matching:
-- the importer derives one-word aliases from each answer's distinctive words, and the
-- matcher suggests an answer when one word of the input is such an alias.
ALTER TABLE prompts ADD COLUMN short_names INTEGER NOT NULL DEFAULT 0;
