-- When ai-care-insights last asked Gemini about this user (whatever the answer, incl. NONE).
-- Lets the job run hourly while calling Gemini at most once a day per user.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS last_care_check_at timestamptz;
