-- New users default to English (Hebrew only when chosen in Settings).
-- Only changes the default for NEW rows; existing users keep their current value.
ALTER TABLE user_profiles ALTER COLUMN language SET DEFAULT 'en';
