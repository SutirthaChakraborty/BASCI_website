-- Match day: reports after a game, awards, training plans, a coach's note for each player, and a small store for weather and news.
ALTER TABLE sessions ADD COLUMN training INTEGER NOT NULL DEFAULT 0; -- 1: a coached practice, with a plan of drills
ALTER TABLE sessions ADD COLUMN plan TEXT;            -- drills chosen by hand, as JSON; empty: the automatic plan
ALTER TABLE sessions ADD COLUMN score TEXT;           -- "3-2", in the order of the teams
ALTER TABLE sessions ADD COLUMN potm_booking_id TEXT; -- player of the match
ALTER TABLE sessions ADD COLUMN report_note TEXT;     -- a line about the game, for everyone
ALTER TABLE sessions ADD COLUMN report_at TEXT;       -- when the report went on the website; empty: not shown
ALTER TABLE sessions ADD COLUMN report_auto INTEGER NOT NULL DEFAULT 0; -- 1: published by itself with the suggested stars, nobody has looked at it yet
ALTER TABLE weekly ADD COLUMN training INTEGER NOT NULL DEFAULT 0;
UPDATE weekly SET training = 1 WHERE weekday = 3;
UPDATE sessions SET training = 1 WHERE event IS NULL AND source = 'web' AND slot IS NOT NULL AND CAST(strftime('%w', slot) AS INTEGER) = 3;

-- Stars and a remark for one player in one game. Shown to that player, and to everyone only as "stars of the week", once the report is published.
ALTER TABLE bookings ADD COLUMN stars INTEGER CHECK (stars BETWEEN 1 AND 5);
ALTER TABLE bookings ADD COLUMN remark TEXT;
-- A standing note from the coach. Only that player sees it, in their own area.
ALTER TABLE people ADD COLUMN coach_note TEXT;

-- Player of the month, when staff choose someone other than the one the reports point to. period: 2027-01
CREATE TABLE awards (period TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), note TEXT, at TEXT NOT NULL);
-- Things fetched from outside and kept for a while: the weather for a game, football headlines.
CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);

-- auto_report: stars go out by themselves the morning after a game when nobody wrote a report. Off until the club switches it on.
INSERT OR IGNORE INTO settings VALUES ('teams_on_confirm','1'), ('show_news','1'), ('show_weather','1'), ('show_popup','1'), ('sounds','1'), ('auto_report','0');
