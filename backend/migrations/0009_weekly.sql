-- The games that happen every week. Each one is put on the website by itself, a few weeks ahead (src/weekly.js).
CREATE TABLE weekly (
  weekday INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6), -- 0 is Sunday
  active INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL, starts TEXT, ends TEXT, -- HH:MM; nothing is added until both are known
  venue TEXT NOT NULL, eircode TEXT, lat REAL, lng REAL, map_url TEXT,
  price_cents INTEGER NOT NULL, pitch_cost_cents INTEGER NOT NULL,
  capacity INTEGER NOT NULL, min_players INTEGER NOT NULL, weeks INTEGER NOT NULL DEFAULT 4
);
-- Usual places; the pitch cost, price and numbers are what the club's 2026 records show.
INSERT INTO weekly (weekday, title, venue, price_cents, pitch_cost_cents, capacity, min_players) VALUES
  (6, 'Saturday football', 'Coolmine Sports & Leisure Centre, Clonsilla', 500, 7000, 20, 10),
  (3, 'Wednesday practice', 'Astropark Tallaght', 500, 7000, 20, 10);
-- The weekly date a game stands for. It stays the same when the game is moved or cancelled, so the date is never filled twice.
ALTER TABLE sessions ADD COLUMN slot TEXT;
CREATE UNIQUE INDEX sessions_slot ON sessions (slot);
