-- What a member tells the club about themselves. Age is worked out from the birthday, so it stays right.
ALTER TABLE people ADD COLUMN birth_day INTEGER;
ALTER TABLE people ADD COLUMN birth_month INTEGER;
ALTER TABLE people ADD COLUMN birth_year INTEGER;
ALTER TABLE people ADD COLUMN gender TEXT CHECK (gender IN ('woman','man','other','private'));
ALTER TABLE people ADD COLUMN size TEXT;      -- T-shirt and jersey size
ALTER TABLE people ADD COLUMN interests TEXT; -- football,cricket,...
ALTER TABLE people ADD COLUMN adult_at TEXT;  -- when it was confirmed that they are 18 or over
ALTER TABLE people ADD COLUMN show_on_site INTEGER NOT NULL DEFAULT 0; -- 1: they agreed to appear among the members on the website
-- The avatar drawn from a member's photo. The photo itself never leaves their device. A new picture gets a new id.
CREATE TABLE avatars (id TEXT PRIMARY KEY, person_id TEXT NOT NULL UNIQUE REFERENCES people(id), image TEXT NOT NULL, created_at TEXT NOT NULL);
-- Typed while joining, and moved to the person once the membership is paid.
ALTER TABLE memberships ADD COLUMN details TEXT;
-- What to call an event that fits none of the usual types.
ALTER TABLE sessions ADD COLUMN event_label TEXT;
