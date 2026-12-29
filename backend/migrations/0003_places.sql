-- Where a game is played. A pin (lat, lng), an Eircode and a map link are all optional.
ALTER TABLE sessions ADD COLUMN eircode TEXT;
ALTER TABLE sessions ADD COLUMN lat REAL;
ALTER TABLE sessions ADD COLUMN lng REAL;
ALTER TABLE sessions ADD COLUMN map_url TEXT;
