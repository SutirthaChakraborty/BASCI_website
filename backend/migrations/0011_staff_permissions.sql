-- What each Captain/Coach login may do beyond games and events: any of players, money, website (comma separated).
ALTER TABLE staff ADD COLUMN can TEXT NOT NULL DEFAULT '';
