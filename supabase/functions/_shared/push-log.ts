// Shared helper: records every push delivery attempt in the push_logs table.
// Never throws, so logging problems can't break push sending.

export type PushLogType =
  | 'treatment_due'
  | 'weather'
  | 'care_insight'
  | 'friend_request'
  | 'community_share'
  | 'test'
  | 'admin_alert'
  | 'trial_reminder'

interface LogPushArgs {
  userId: string
  subscriptionId?: string | null
  type: PushLogType
  payload: string // the JSON string that was sent to the browser
  statusCode?: number | null
  error?: unknown
}

export async function logPush(supabase: any, args: LogPushArgs): Promise<void> {
  try {
    let title: string | null = null
    let body: string | null = null
    let url: string | null = null
    try {
      const p = JSON.parse(args.payload)
      title = p.title ?? null
      body = p.body ?? null
      url = p.url ?? p.data?.url ?? null
    } catch { /* keep nulls */ }

    const code = args.statusCode ?? (args.error as any)?.statusCode ?? null
    let status: 'sent' | 'failed' | 'expired'
    if (!args.error && code !== null && code >= 200 && code < 300) status = 'sent'
    else if (code === 404 || code === 410) status = 'expired'
    else status = 'failed'

    const error = args.error
      ? String((args.error as any)?.body ?? (args.error as any)?.message ?? args.error).slice(0, 500)
      : (status === 'failed' && code !== null ? `HTTP ${code}` : null)

    const { error: insertErr } = await supabase.from('push_logs').insert({
      user_id: args.userId,
      subscription_id: args.subscriptionId ?? null,
      type: args.type,
      title,
      body,
      url,
      status,
      status_code: code,
      error,
    })
    if (insertErr) console.warn('push_logs insert failed:', insertErr.message)
  } catch (e) {
    console.warn('logPush error:', e)
  }
}
