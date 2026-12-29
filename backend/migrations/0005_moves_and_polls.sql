-- Where a game was before the admin moved it to another day or time.
ALTER TABLE sessions ADD COLUMN moved_from TEXT;
-- "Who's free?": the admin suggests one or more dates for a game day or tournament, players say if they could come. Nobody pays.
CREATE TABLE polls (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('football','badminton','tournament','other')),
  venue TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')), created_at TEXT NOT NULL
);
CREATE TABLE poll_dates (id TEXT PRIMARY KEY, poll_id TEXT NOT NULL REFERENCES polls(id), starts_at TEXT NOT NULL); -- Irish time; just a date when the time isn't known
CREATE INDEX poll_dates_poll ON poll_dates (poll_id);
CREATE TABLE poll_answers (
  date_id TEXT NOT NULL REFERENCES poll_dates(id), person_id TEXT NOT NULL REFERENCES people(id),
  answer TEXT NOT NULL CHECK (answer IN ('yes','maybe','no')), at TEXT NOT NULL, PRIMARY KEY (date_id, person_id)
);
CREATE INDEX poll_answers_person ON poll_answers (person_id);
