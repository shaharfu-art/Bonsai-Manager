-- Per-type push notification preferences, e.g. {"weather_frost": false}.
-- A missing key means the type is ENABLED, so every user starts with everything on.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
