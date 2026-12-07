// Shared local-time helpers for push scheduling.
export const DEFAULT_TZ = 'Asia/Jerusalem'

// Returns a valid IANA time zone, falling back to Israel for missing/invalid values.
export function safeTz(tz: unknown): string {
  if (typeof tz !== 'string' || !tz) return DEFAULT_TZ
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    return DEFAULT_TZ
  }
}

// Local time of day as a decimal hour (e.g. 5.5 = 05:30) in the given zone.
export function localHour(tz: unknown, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: safeTz(tz), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now)
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  return h + m / 60
}

// Quiet hours: 22:00–05:30 local time.
export function isQuietHours(tz: unknown, now: Date = new Date()): boolean {
  const t = localHour(tz, now)
  return t >= 22 || t < 5.5
}

// Local calendar date as YYYY-MM-DD in the given zone.
export function localDateStr(tz: unknown, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: safeTz(tz), year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
