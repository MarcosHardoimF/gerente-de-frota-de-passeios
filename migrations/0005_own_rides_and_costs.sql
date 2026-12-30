-- 1 when an administrator drives: driver_id is that administrator and no driver's share is due.
ALTER TABLE rides ADD COLUMN self_drive INTEGER NOT NULL DEFAULT 0;
-- Money of the private rides besides the rides themselves: fuel, tolls, tips.
CREATE TABLE IF NOT EXISTS ride_tx (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  category TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ride_tx_date ON ride_tx(date);
