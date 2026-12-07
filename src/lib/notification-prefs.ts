// Per-type push preferences stored in user_profiles.notification_prefs (jsonb).
// A missing key means ENABLED. Keep keys in sync with supabase/functions/_shared/prefs.ts.

export type PrefKey =
  | 'treatment_due'
  | 'weather_heat'
  | 'weather_frost'
  | 'weather_wind'
  | 'weather_rain'
  | 'weather_dry'
  | 'care_insight'
  | 'friend_request'
  | 'community_share'

export type NotificationPrefs = Partial<Record<PrefKey, boolean>>

export const isPrefEnabled = (prefs: NotificationPrefs | null | undefined, key: PrefKey) => prefs?.[key] !== false

export const WEATHER_KEYS: PrefKey[] = ['weather_heat', 'weather_frost', 'weather_wind', 'weather_rain', 'weather_dry']

export const PREF_LABELS: Record<PrefKey, { icon: string; he: string; en: string }> = {
  treatment_due: { icon: '🌿', he: 'תזכורות טיפול', en: 'Care reminders' },
  weather_heat: { icon: '🔥', he: 'חום וחום קיצוני', en: 'Heat & extreme heat' },
  weather_frost: { icon: '🥶', he: 'כפור', en: 'Frost' },
  weather_wind: { icon: '💨', he: 'רוח חזקה', en: 'Strong wind' },
  weather_rain: { icon: '🌧️', he: 'גשם כבד', en: 'Heavy rain' },
  weather_dry: { icon: '🏜️', he: 'יובש (רוח מזרחית, שרב)', en: 'Dry air (dry wind, haze)' },
  care_insight: { icon: '🌱', he: 'תובנות AI', en: 'AI care insights' },
  friend_request: { icon: '🤝', he: 'בקשות חברות', en: 'Friend requests' },
  community_share: { icon: '🌳', he: 'שיתופים בקהילה', en: 'Community shares' },
}
