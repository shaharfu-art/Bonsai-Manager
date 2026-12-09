// Shared helper: records every run of a scheduled Edge Function in job_runs (admin "Jobs" card + job-monitor).
// Wraps the function's handler; logging problems never change the handler's response.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'

export type JobName = 'push' | 'weather' | 'care_insights' | 'monitor'

// Push types each job sends, used to count the pushes of a run from push_logs
const JOB_PUSH_TYPES: Record<JobName, string[]> = {
  push: ['treatment_due', 'trial_reminder'],
  weather: ['weather'],
  care_insights: ['care_insight'],
  monitor: ['admin_alert'],
}

type PushCounts = Record<string, { sent: number; failed: number; expired: number }>

export async function runTracked(
  job: JobName,
  req: Request,
  handler: (req: Request) => Promise<Response>,
): Promise<Response> {
  if (req.method === 'OPTIONS') return handler(req)

  const secret = Deno.env.get('CRON_SECRET') || ''
  const auth = req.headers.get('authorization') || ''
  let secretParam = ''
  try { secretParam = new URL(req.url).searchParams.get('secret') || '' } catch { /* ignore */ }
  const isCron = !!secret && (auth === `Bearer ${secret}` || secretParam === secret)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const startedAt = new Date()

  let runId: number | null = null
  try {
    const { data } = await supabase
      .from('job_runs')
      .insert({ job, trigger: isCron ? 'cron' : 'manual', status: 'running', started_at: startedAt.toISOString() })
      .select('id')
      .single()
    runId = data?.id ?? null
  } catch (e) {
    console.warn('job_runs insert failed:', e)
  }

  let res: Response
  let thrown: unknown = null
  try {
    res = await handler(req)
  } catch (e) {
    thrown = e
    res = new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (runId !== null) {
    try {
      let summary: unknown = null
      try {
        const text = await res.clone().text()
        summary = text ? JSON.parse(text.slice(0, 4000)) : null
      } catch { summary = null }

      const status = res.status === 401 ? 'unauthorized' : res.ok && !thrown ? 'ok' : 'error'
      const errorText = status === 'error'
        ? String((summary as any)?.error ?? (thrown as Error)?.message ?? `HTTP ${res.status}`).slice(0, 500)
        : status === 'unauthorized' ? 'Unauthorized (wrong or missing secret)' : null

      // Pushes sent during this run, by type and status
      let pushCounts: PushCounts | null = null
      if (status === 'ok') {
        const { data: logs } = await supabase
          .from('push_logs')
          .select('type, status')
          .in('type', JOB_PUSH_TYPES[job])
          .gte('created_at', startedAt.toISOString())
          .limit(10000)
        pushCounts = {}
        for (const l of logs ?? []) {
          const c = pushCounts[l.type] ??= { sent: 0, failed: 0, expired: 0 }
          if (l.status === 'sent' || l.status === 'failed' || l.status === 'expired') c[l.status as 'sent']++
        }
      }

      const finishedAt = new Date()
      await supabase.from('job_runs').update({
        trigger: status === 'unauthorized' ? 'unknown' : isCron ? 'cron' : 'manual',
        status,
        finished_at: finishedAt.toISOString(),
        duration_ms: finishedAt.getTime() - startedAt.getTime(),
        http_status: res.status,
        summary,
        push_counts: pushCounts,
        error: errorText,
      }).eq('id', runId)
    } catch (e) {
      console.warn('job_runs update failed:', e)
    }
  }

  return res
}
