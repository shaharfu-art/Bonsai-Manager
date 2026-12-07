// Per-type push preferences stored in user_profiles.notification_prefs (jsonb).
// A missing key means ENABLED; only an explicit `false` turns a type off.
// Keep keys in sync with src/lib/notification-prefs.ts.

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

export function isPrefEnabled(prefs: unknown, key: PrefKey): boolean {
  if (!prefs || typeof prefs !== 'object') return true
  return (prefs as Record<string, unknown>)[key] !== false
}

// Maps a weather-check alert type to its preference key
export function weatherPrefKey(alertType: string): PrefKey {
  switch (alertType) {
    case 'extreme_heat':
    case 'heatwave':
      return 'weather_heat'
    case 'frost':
      return 'weather_frost'
    case 'strong_wind':
      return 'weather_wind'
    case 'heavy_rain':
      return 'weather_rain'
    default: // dry_east_wind, haze, hot_dry
      return 'weather_dry'
  }
}

// Map user_id -> notification_prefs for a set of users
export async function getUserPrefs(supabase: any, userIds: string[]): Promise<Map<string, unknown>> {
  const map = new Map<string, unknown>()
  if (userIds.length === 0) return map
  const { data } = await supabase.from('user_profiles').select('id, notification_prefs').in('id', userIds)
  for (const row of data ?? []) map.set(row.id, row.notification_prefs)
  return map
}
