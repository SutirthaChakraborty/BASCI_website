-- A tournament, social night, women's event and so on. Empty for the ordinary weekly games.
ALTER TABLE sessions ADD COLUMN event TEXT CHECK (event IN ('tournament','women','social','badminton','cricket','hike','other'));
ALTER TABLE sessions ADD COLUMN about TEXT; -- what visitors should know about the event
