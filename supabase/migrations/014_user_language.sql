-- User's UI language, used by the server for push notifications (and later emails).
-- Synced from the app on language change and on every app load.
-- Existing users start as 'he' and get updated on their next visit.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'he'
  CHECK (language IN ('he', 'en'));
