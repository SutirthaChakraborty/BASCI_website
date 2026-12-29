-- A game first collects players who register and pay. The admin books the pitch once there are enough, then confirms the game.
ALTER TABLE sessions ADD COLUMN min_players INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN confirmed_at TEXT; -- empty: still collecting players
ALTER TABLE sessions ADD COLUMN ready_at TEXT;     -- when enough players had registered, so the admin is told once
UPDATE sessions SET confirmed_at = created_at;
