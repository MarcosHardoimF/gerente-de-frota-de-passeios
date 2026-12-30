-- Removed drivers stay only as a name on past rides.
ALTER TABLE users ADD COLUMN deleted_at INTEGER;
-- Hour (Florida time) of the administrator's daily reminder; NULL turns it off.
ALTER TABLE users ADD COLUMN remind_at INTEGER DEFAULT 20;
-- The last day it was sent, so it never goes out twice.
ALTER TABLE users ADD COLUMN reminded_on TEXT;
