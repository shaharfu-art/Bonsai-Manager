// Shared language helpers for push notifications.
export type Lang = 'he' | 'en'

export const normalizeLang = (v: unknown): Lang => (v === 'en' ? 'en' : 'he')

// Returns a map user_id -> language from user_profiles (default 'he').
export async function getUserLanguages(supabase: any, userIds: string[]): Promise<Map<string, Lang>> {
  const map = new Map<string, Lang>()
  if (userIds.length === 0) return map
  const { data } = await supabase.from('user_profiles').select('id, language').in('id', userIds)
  for (const row of data ?? []) map.set(row.id, normalizeLang(row.language))
  return map
}
