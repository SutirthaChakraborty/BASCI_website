-- More detail on what the club spends, and a note on each game for the game log.
ALTER TABLE expenses ADD COLUMN paid_to TEXT;                       -- the venue, shop or person
ALTER TABLE expenses ADD COLUMN paid_by TEXT;                       -- who paid it for the club, if someone did
ALTER TABLE expenses ADD COLUMN method TEXT;
ALTER TABLE expenses ADD COLUMN to_pay INTEGER NOT NULL DEFAULT 0;  -- 1: the venue, or whoever paid for the club, still has to get the money
ALTER TABLE sessions ADD COLUMN note TEXT;
