-- 1 once a player has picked a position themselves, so "Anywhere" can be told apart from "never asked".
ALTER TABLE people ADD COLUMN position_chosen INTEGER NOT NULL DEFAULT 0;
