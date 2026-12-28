-- One row per device with alerts on. Tied to the sign-in: when the session ends, its alerts stop.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en'
);
CREATE INDEX IF NOT EXISTS push_subs_session ON push_subs (session);
