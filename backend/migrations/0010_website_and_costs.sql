-- More detail on what the club spends.
ALTER TABLE expenses ADD COLUMN note TEXT;        -- anything worth remembering
ALTER TABLE expenses ADD COLUMN receipt_ref TEXT; -- receipt or invoice number
ALTER TABLE expenses ADD COLUMN added_by TEXT;    -- who entered it

-- What the Super Admin can change about the public website (src/website.js). An empty value means "not used".
INSERT OR IGNORE INTO settings VALUES
 ('notice_text',''), ('notice_link',''), ('notice_until',''),
 ('email','bengalsportsireland@gmail.com'), ('phone','+353 87 991 2745'),
 ('facebook','https://www.facebook.com/profile.php?id=61572975043620'), ('instagram','https://www.instagram.com/basci012025/'), ('youtube','https://www.youtube.com/@bengalsportsireland'),
 ('home_intro','BASCI is a football community in Dublin, open to everyone. We play every Saturday and train with a coach every Wednesday.'),
 ('show_members','1'), ('show_penalty','1');

-- The people on the Our Team page. photo: a picture that ships with the website; picture: one uploaded in Club Admin (base64 JPEG).
CREATE TABLE team (
  id TEXT PRIMARY KEY, section TEXT NOT NULL CHECK (section IN ('committee','coach','women')),
  name TEXT NOT NULL, role TEXT NOT NULL, about TEXT, photo TEXT, picture TEXT,
  sort INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
);
-- As the page stood when this was added.
INSERT INTO team (id, section, name, role, about, photo, sort, updated_at) VALUES
 ('team-1','committee','Maloy Chatterjee','Chairman','Leading BASCI with vision and dedication, Maloy brings years of experience in community building and sports management.','assets/images/club/team-maloy-chatterjee.webp',1,'2026-12-29T00:00:00.000Z'),
 ('team-2','committee','Indrajit Bose','President','As President, Indrajit drives the club''s strategic initiatives and ensures our community continues to flourish.','assets/images/club/team-indrajit-bose.webp',2,'2026-12-29T00:00:00.000Z'),
 ('team-3','committee','Joydeep Roy','General Secretary','Joydeep manages day-to-day operations and coordinates all club activities with precision and enthusiasm.','assets/images/club/team-joydeep-roy.webp',3,'2026-12-29T00:00:00.000Z'),
 ('team-4','committee','Niladri Das','Treasurer','Niladri ensures the club''s financial health and manages all monetary matters with transparency and care.','assets/images/club/team-niladri-das.webp',4,'2026-12-29T00:00:00.000Z'),
 ('team-5','coach','David Juste','Football manager','David manages and coaches the BASCI football team. He led the squad through FACE Cup Season 4 in the summer of 2026, and the club’s thank-you said it best: a great coach builds belief and creates unity.','assets/images/club/team-david.webp',1,'2026-12-29T00:00:00.000Z'),
 ('team-6','women','Moumita Paul','Women''s Wing',NULL,'assets/images/club/team-moumita-paul.webp',1,'2026-12-29T00:00:00.000Z'),
 ('team-7','women','Sarada Bhattacherjee','Women''s Wing',NULL,'assets/images/club/team-sarada-bhattacherjee.webp',2,'2026-12-29T00:00:00.000Z'),
 ('team-8','women','Dipannita Singha','Women''s Wing',NULL,'assets/images/club/team-dipannita-singha.webp',3,'2026-12-29T00:00:00.000Z'),
 ('team-9','women','Susmita Bhowmick','Women''s Wing',NULL,'assets/images/club/team-susmita-bhowmick.webp',4,'2026-12-29T00:00:00.000Z');
