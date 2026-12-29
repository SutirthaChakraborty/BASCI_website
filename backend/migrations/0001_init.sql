-- Money is stored in cents. *_on columns are Irish calendar dates; *_at columns are UTC timestamps,
-- except sessions.starts_at / ends_at, which are Irish wall-clock times (YYYY-MM-DDTHH:MM).
CREATE TABLE people (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE COLLATE NOCASE, phone TEXT,
  position TEXT NOT NULL DEFAULT 'ANY' CHECK (position IN ('GK','DEF','MID','FWD','ANY')),
  rating INTEGER NOT NULL DEFAULT 3 CHECK (rating BETWEEN 1 AND 5), -- only staff ever see this
  member_flag INTEGER NOT NULL DEFAULT 0,  -- member discount given by hand (for example from the old spreadsheet)
  is_new INTEGER NOT NULL DEFAULT 0,       -- signed up on the website and not yet checked by an admin
  link_version INTEGER NOT NULL DEFAULT 1, -- raising this cancels the player's old private link
  archived INTEGER NOT NULL DEFAULT 0,     -- hidden from lists, history kept
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, sport TEXT NOT NULL CHECK (sport IN ('football','badminton','other')),
  title TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, venue TEXT NOT NULL,
  pricing TEXT NOT NULL CHECK (pricing IN ('split','fixed')), -- split: pitch cost shared after the game; fixed: everyone pays price_cents
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0), pitch_cost_cents INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  teams TEXT, teams_published INTEGER NOT NULL DEFAULT 0,
  settled_at TEXT, settle_note TEXT,         -- settle_note 'hold': an admin undid the charge, so don't charge automatically again
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','sheet')), created_at TEXT NOT NULL
);
CREATE INDEX sessions_start ON sessions (starts_at);
CREATE TABLE plans (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, price_cents INTEGER NOT NULL CHECK (price_cents >= 50),
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL
);
INSERT INTO plans VALUES
 ('adult','Adult Membership','For players and fans who live and breathe sport.',6000,1,1),
 ('student','Student Membership','For students who love sport and want to connect. Valid student ID required.',4000,1,2),
 ('associate','Associate Membership','For supporters who may not play but want to stay involved.',5000,1,3);
CREATE TABLE products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, price_cents INTEGER NOT NULL CHECK (price_cents >= 50),
  sizes TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO products VALUES ('jersey','BASCI all-purpose jersey kit','Wear the tiger at training and on match day.',1500,'S,M,L,XL,XXL',1);
CREATE TABLE payments (
  id TEXT PRIMARY KEY, person_id TEXT REFERENCES people(id), payer_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('football','badminton','membership','jersey','other')), description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), fee_cents INTEGER NOT NULL DEFAULT 0,
  refunded_cents INTEGER NOT NULL DEFAULT 0, wallet INTEGER NOT NULL DEFAULT 0, -- 1: adds to the player's balance
  status TEXT NOT NULL CHECK (status IN ('pending','paid','partly_refunded','refunded','expired')),
  method TEXT NOT NULL CHECK (method IN ('sumup','demo','link','cash','bank','wix','sheet')),
  checkout_id TEXT UNIQUE, transaction_id TEXT, checkout_url TEXT,
  created_at TEXT NOT NULL, expires_at TEXT, paid_at TEXT, paid_on TEXT
);
CREATE INDEX payments_paid ON payments (paid_on);
CREATE INDEX payments_person ON payments (person_id);
CREATE INDEX payments_status ON payments (status, created_at);
CREATE TABLE refunds (
  id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  refunded_on TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE bookings (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), person_id TEXT NOT NULL REFERENCES people(id),
  payment_id TEXT REFERENCES payments(id), name TEXT NOT NULL, hide_name INTEGER NOT NULL DEFAULT 0,
  price_cents INTEGER NOT NULL DEFAULT 0, -- what this player is expected to pay, agreed when booking
  free INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','cancelled')), attended INTEGER,
  hold_until TEXT, created_at TEXT NOT NULL
);
CREATE INDEX bookings_session ON bookings (session_id, status);
CREATE INDEX bookings_person ON bookings (person_id);
CREATE INDEX bookings_payment ON bookings (payment_id);
-- Every change to a player's balance. The balance is always the sum of these rows.
CREATE TABLE ledger (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), amount_cents INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opening','payment','game','refund','adjustment')),
  booking_id TEXT UNIQUE REFERENCES bookings(id), payment_id TEXT REFERENCES payments(id), note TEXT NOT NULL,
  on_date TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX ledger_person ON ledger (person_id, on_date);
CREATE TABLE memberships (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), plan_id TEXT NOT NULL REFERENCES plans(id),
  payment_id TEXT REFERENCES payments(id), status TEXT NOT NULL CHECK (status IN ('pending','active','cancelled')),
  starts_on TEXT, ends_on TEXT, created_at TEXT NOT NULL
);
CREATE INDEX memberships_person ON memberships (person_id);
CREATE INDEX memberships_payment ON memberships (payment_id);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), payment_id TEXT NOT NULL REFERENCES payments(id),
  product_id TEXT NOT NULL REFERENCES products(id), size TEXT NOT NULL, print_name TEXT, print_number TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','ordered','ready','delivered','cancelled')), created_at TEXT NOT NULL
);
CREATE INDEX orders_payment ON orders (payment_id);
CREATE TABLE expenses (
  id TEXT PRIMARY KEY, spent_on TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), session_id TEXT REFERENCES sessions(id), created_at TEXT NOT NULL
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings VALUES
 ('owe_limit_cents','2500'),   -- a known player may join without paying first until they owe this much
 ('cancel_hours','24'), ('surcharge_pct','10'), ('discount_pct','20'),
 ('auto_charge_hours','24'), -- charge a finished game this long after it ends; 0 turns it off
 ('teams_hours','3'),       -- show the teams on the website this long before the start; 0 waits for a manager
 ('fee_pct','0'),              -- SumUp's fee, used to estimate card fees
 ('whatsapp','https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd'),
 ('football_link','https://pay.sumup.com/b2c/QS089B64'), ('jersey_link','https://pay.sumup.com/b2c/QOBVAQXJ');
CREATE TABLE staff (id TEXT PRIMARY KEY, name TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE notifications (id TEXT PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, person_id TEXT, is_read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE rate_hits (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX rate_key ON rate_hits (key, at);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);
