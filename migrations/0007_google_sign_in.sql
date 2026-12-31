-- Google account each person linked to their own access. google_sub is Google's permanent id; the email is only shown back.
ALTER TABLE users ADD COLUMN google_sub TEXT;
ALTER TABLE users ADD COLUMN google_email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(google_sub);
