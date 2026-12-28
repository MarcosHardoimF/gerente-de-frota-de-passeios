-- JOBs Of Dj schema. Money is stored in integer cents, dates as YYYY-MM-DD.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin','driver')),
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  pass_hash TEXT NOT NULL,
  recovery_hash TEXT,
  must_change INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_key ON login_attempts(key, at);
CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  business TEXT NOT NULL CHECK (business IN ('turo','uber')),
  name TEXT NOT NULL,
  year TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '',
  payment_cents INTEGER NOT NULL DEFAULT 0,
  insurance_cents INTEGER NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  image_id TEXT,
  post_from TEXT NOT NULL,
  last_posted TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tx (
  id TEXT PRIMARY KEY,
  business TEXT NOT NULL CHECK (business IN ('turo','uber')),
  vehicle_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  category TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  auto INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tx_date ON tx(date);
CREATE TABLE IF NOT EXISTS rides (
  id TEXT PRIMARY KEY,
  rev TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  passenger TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  pax INTEGER NOT NULL DEFAULT 1,
  pickup TEXT NOT NULL,
  pickup_note TEXT NOT NULL DEFAULT '',
  dropoff TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  private_note TEXT NOT NULL DEFAULT '',
  collect INTEGER NOT NULL DEFAULT 0,
  plus_tip INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  driver_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','completed','cancelled')),
  driver_id TEXT,
  settled_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rides_date ON rides(date);
CREATE INDEX IF NOT EXISTS rides_driver ON rides(driver_id, date);
CREATE TABLE IF NOT EXISTS offers (
  ride_id TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('offered','accepted','declined')),
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (ride_id, driver_id)
);
CREATE INDEX IF NOT EXISTS offers_driver ON offers(driver_id, status);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
