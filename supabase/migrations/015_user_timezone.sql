-- User's IANA time zone (e.g. 'Asia/Jerusalem', 'America/New_York').
-- Synced from the browser on every app load. Used for push quiet hours and local send time.
-- Existing users start as 'Asia/Jerusalem' (current behavior) until their next visit.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Jerusalem';
