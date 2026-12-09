// Supabase Edge Function: job-monitor
// Run by pg_cron (inside Supabase, independent of cron-job.org) every 30 minutes.
// Checks the scheduled jobs recorded in job_runs and pushes the admins when a job fails,
// is late, or recovers. Alerts only on state changes, plus a reminder every 24h while broken.

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { logPush } from '../_shared/push-log.ts'
import { runTracked } from '../_shared/job-run.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!
const CRON_SECRET = Deno.env.get('CRON_SECRET') || ''

// Late = no cron run for more than ~2× the cron-job.org interval
const JOBS: Array<{ job: 'push' | 'weather' | 'care_insights'; label: string; lateAfterMin: number }> = [
  { job: 'push', label: 'Push (תזכורות טיפול)', lateAfterMin: 130 },
  { job: 'care_insights', label: 'Care Insights', lateAfterMin: 130 },
  { job: 'weather', label: 'Weather', lateAfterMin: 750 },
]
const STUCK_AFTER_MIN = 15 // a run still "running" after this was killed (timeout/crash)
const REMIND_EVERY_HOURS = 24

type State = 'ok' | 'error' | 'late'

serve((req) => runTracked('monitor', req, handle))

async function handle(req: Request): Promise<Response> {
  if (!CRON_SECRET || req.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  const { error: cleanupErr } = await supabase.rpc('cleanup_job_runs')
  if (cleanupErr) console.warn('cleanup_job_runs failed:', cleanupErr.message)

  const { data: states } = await supabase.from('job_alert_state').select('job, state, since, alerted_at')
  const stateMap = new Map((states ?? []).map(s => [s.job, s]))
  const now = Date.now()
  const alerts: string[] = []
  const result: Record<string, { state: State; reason: string }> = {}

  for (const j of JOBS) {
    const prev = stateMap.get(j.job)
    const { data: lastRows } = await supabase
      .from('job_runs')
      .select('status, started_at, error')
      .eq('job', j.job)
      .eq('trigger', 'cron')
      .order('started_at', { ascending: false })
      .limit(1)
    const last = lastRows?.[0]

    let state: State = 'ok'
    let reason = ''
    const lastAt = last ? new Date(last.started_at).getTime() : new Date(prev?.since ?? now).getTime()
    const minsSince = Math.round((now - lastAt) / 60000)

    if (last?.status === 'error') {
      state = 'error'
      reason = `ההרצה האחרונה נכשלה: ${String(last.error ?? '').slice(0, 120)}`
    } else if (last?.status === 'running' && minsSince > STUCK_AFTER_MIN) {
      state = 'error'
      reason = 'ההרצה האחרונה לא הסתיימה (כנראה חרגה מזמן הריצה)'
    } else if (minsSince > j.lateAfterMin) {
      state = 'late'
      reason = last ? `לא רץ כבר ${fmtAgo(minsSince)}` : `לא רץ מאז שהתחיל הניטור (${fmtAgo(minsSince)})`
      const { count } = await supabase
        .from('job_runs')
        .select('id', { count: 'exact', head: true })
        .eq('job', j.job)
        .eq('status', 'unauthorized')
        .gte('started_at', new Date(lastAt).toISOString())
      if (count && count > 0) reason += ` · ${count} ניסיונות עם סיסמה שגויה – בדוק את הכותרת Authorization ב-cron-job.org`
    }
    result[j.job] = { state, reason }

    const prevState = (prev?.state ?? 'ok') as State
    const remindDue = state !== 'ok' && prev?.alerted_at &&
      now - new Date(prev.alerted_at).getTime() > REMIND_EVERY_HOURS * 3600 * 1000

    if (state !== prevState) {
      await supabase.from('job_alert_state').upsert({
        job: j.job, state, since: new Date().toISOString(), alerted_at: new Date().toISOString(),
      })
      alerts.push(state === 'ok' ? `✅ ${j.label} חזר לפעול` : `⚠️ ${j.label}: ${reason}`)
    } else if (remindDue) {
      await supabase.from('job_alert_state').update({ alerted_at: new Date().toISOString() }).eq('job', j.job)
      alerts.push(`⏰ עדיין לא תקין – ${j.label}: ${reason}`)
    }
  }

  let pushed = 0
  if (alerts.length > 0) pushed = await notifyAdmins(supabase, alerts)

  return new Response(JSON.stringify({ jobs: result, alerts: alerts.length, pushed }), {
    headers: { 'Content-Type': 'application/json' },
  })
}

function fmtAgo(mins: number): string {
  if (mins < 60) return `${mins} דקות`
  const h = Math.round(mins / 60)
  return h < 48 ? `${h} שעות` : `${Math.round(h / 24)} ימים`
}

async function notifyAdmins(supabase: any, lines: string[]): Promise<number> {
  const { data: admins } = await supabase.from('user_profiles').select('id').eq('role', 'admin')
  const adminIds = (admins ?? []).map((a: any) => a.id)
  if (adminIds.length === 0) return 0
  const { data: subs } = await supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', adminIds)
  if (!subs || subs.length === 0) return 0

  const payload = JSON.stringify({
    title: lines.every(l => l.startsWith('✅')) ? '✅ Jobs חזרו לפעול' : '⚠️ בעיה ב-Jobs',
    body: lines.join('\n'),
    icon: '/pwa-192x192.png',
    url: '/admin',
  })
  const webPush = await import('npm:web-push@3.6.7')
  webPush.setVapidDetails('mailto:noreply@bonsai-manager.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
  let sent = 0
  for (const sub of subs) {
    try {
      const res = await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)
      await logPush(supabase, { userId: sub.user_id, subscriptionId: sub.id, type: 'admin_alert', payload, statusCode: res.statusCode })
      sent++
    } catch (e) {
      await logPush(supabase, { userId: sub.user_id, subscriptionId: sub.id, type: 'admin_alert', payload, error: e })
    }
  }
  return sent
}
