-- The calendar used to be one for everybody. Now each administrator connects their own (key "calendar:<user id>"),
-- and the shared address, which works like a password, does not stay behind.
DELETE FROM settings WHERE key = 'calendar';
