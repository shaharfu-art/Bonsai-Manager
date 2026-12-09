import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase-client'

// Scheduled jobs (cron-job.org → Edge Functions; job-monitor via pg_cron). Late = no cron run for ~2× the interval.
type JobName = 'push' | 'care_insights' | 'weather' | 'monitor'
const JOBS: Array<{ job: JobName; icon: string; he: string; en: string; everyHe: string; everyEn: string; lateAfterMin: number }> = [
  { job: 'push', icon: '🌿', he: 'Push – תזכורות טיפול', en: 'Push – care reminders', everyHe: 'כל שעה', everyEn: 'hourly', lateAfterMin: 130 },
  { job: 'care_insights', icon: '🌱', he: 'Care Insights', en: 'Care Insights', everyHe: 'כל שעה', everyEn: 'hourly', lateAfterMin: 130 },
  { job: 'weather', icon: '🌦️', he: 'Weather', en: 'Weather', everyHe: 'כל 6 שעות', everyEn: 'every 6h', lateAfterMin: 750 },
  { job: 'monitor', icon: '🩺', he: 'ניטור (Supabase)', en: 'Monitor (Supabase)', everyHe: 'כל 30 דק׳', everyEn: 'every 30 min', lateAfterMin: 70 },
]
const STUCK_AFTER_MIN = 15

const PUSH_TYPE: Record<string, { icon: string; he: string; en: string }> = {
  treatment_due: { icon: '🌿', he: 'תזכורת טיפול', en: 'Care reminder' },
  weather: { icon: '🌦️', he: 'מזג אוויר', en: 'Weather' },
  care_insight: { icon: '🌱', he: 'תובנת AI', en: 'AI insight' },
  friend_request: { icon: '🤝', he: 'בקשת חברות', en: 'Friend request' },
  community_share: { icon: '🌳', he: 'שיתוף בקהילה', en: 'Community share' },
  trial_reminder: { icon: '⏳', he: 'סוף ניסיון', en: 'Trial ending' },
  test: { icon: '🧪', he: 'בדיקה', en: 'Test' },
  admin_alert: { icon: '🛎️', he: 'התראת אדמין', en: 'Admin alert' },
}

interface Run {
  id: number
  job: JobName
  trigger: 'cron' | 'manual' | 'unknown'
  status: 'running' | 'ok' | 'error' | 'unauthorized'
  started_at: string
  duration_ms: number | null
  push_counts: Record<string, { sent: number; failed: number; expired: number }> | null
  error: string | null
}
interface PushRow { type: string; sent: number; failed: number; expired: number }
interface FailedRow { user_id: string; status: string; status_code: number | null; error: string | null; created_at: string }
interface UserLabel { id: string; name: string; email: string | null }

type Health = 'ok' | 'error' | 'late' | 'pending'

function health(runs: Run[], lateAfterMin: number): { h: Health; lastCron: Run | null; badAuth: number } {
  const cron = runs.filter(r => r.trigger === 'cron')
  const lastCron = cron[0] ?? null
  const badAuth = runs.filter(r => r.status === 'unauthorized' && (!lastCron || r.started_at > lastCron.started_at)).length
  if (!lastCron) return { h: 'pending', lastCron, badAuth }
  const mins = (Date.now() - new Date(lastCron.started_at).getTime()) / 60000
  if (lastCron.status === 'error' || (lastCron.status === 'running' && mins > STUCK_AFTER_MIN)) return { h: 'error', lastCron, badAuth }
  if (mins > lateAfterMin) return { h: 'late', lastCron, badAuth }
  return { h: 'ok', lastCron, badAuth }
}

const ago = (iso: string, he: boolean) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return he ? 'עכשיו' : 'just now'
  if (m < 60) return he ? `לפני ${m} דק׳` : `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return he ? `לפני ${h} שע׳` : `${h}h ago`
  return he ? `לפני ${Math.round(h / 24)} ימים` : `${Math.round(h / 24)}d ago`
}

const countsText = (pc: Run['push_counts'], he: boolean) => {
  if (!pc) return ''
  const parts = Object.entries(pc)
    .filter(([, c]) => c.sent + c.failed + c.expired > 0)
    .map(([t, c]) => `${PUSH_TYPE[t]?.icon ?? '📨'} ${c.sent}${c.failed ? ` (${c.failed}✗)` : ''}`)
  return parts.length ? parts.join(' · ') : (he ? 'לא נשלחו פושים' : 'no pushes')
}

const BADGE: Record<Health, { cls: string; he: string; en: string }> = {
  ok: { cls: 'bg-green-100 text-green-700', he: '🟢 תקין', en: '🟢 OK' },
  error: { cls: 'bg-amber-100 text-amber-700', he: '🟡 נכשל', en: '🟡 Failed' },
  late: { cls: 'bg-red-100 text-red-700', he: '🔴 באיחור', en: '🔴 Late' },
  pending: { cls: 'bg-gray-100 text-gray-500', he: '⏳ ממתין להרצה', en: '⏳ Waiting' },
}
const RUN_STATUS: Record<Run['status'], string> = {
  ok: 'text-green-600', error: 'text-amber-600', unauthorized: 'text-red-600', running: 'text-gray-500',
}

const PERIODS = [
  { key: '24h', hours: 24, he: '24 שעות', en: '24h' },
  { key: '7d', hours: 24 * 7, he: '7 ימים', en: '7d' },
  { key: '30d', hours: 24 * 30, he: '30 יום', en: '30d' },
] as const

const JobsStatusCard: React.FC<{ isRtl: boolean; users: UserLabel[] }> = ({ isRtl, users }) => {
  const he = isRtl
  const [runs, setRuns] = useState<Run[]>([])
  const [loaded, setLoaded] = useState(false)
  const [openJob, setOpenJob] = useState<JobName | null>(null)
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('24h')
  const [pushRows, setPushRows] = useState<PushRow[]>([])
  const [failedType, setFailedType] = useState<string | null>(null)
  const [failedRows, setFailedRows] = useState<FailedRow[]>([])

  const since = useCallback(() => {
    const p = PERIODS.find(x => x.key === period)!
    return new Date(Date.now() - p.hours * 3600 * 1000).toISOString()
  }, [period])

  // Per job, so a job that runs often can't crowd out the others
  const loadRuns = useCallback(() => {
    const from = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()
    Promise.all(JOBS.map(j => supabase
      .from('job_runs')
      .select('id, job, trigger, status, started_at, duration_ms, push_counts, error')
      .eq('job', j.job)
      .gte('started_at', from)
      .order('started_at', { ascending: false })
      .limit(200)
    )).then(results => {
      setRuns(results.flatMap(r => (r.data ?? []) as Run[]))
      setLoaded(true)
    })
  }, [])

  useEffect(() => { loadRuns() }, [loadRuns])

  useEffect(() => {
    supabase.rpc('admin_push_summary', { p_since: since() })
      .then(({ data }) => setPushRows(((data ?? []) as PushRow[]).map(r => ({ ...r, sent: Number(r.sent), failed: Number(r.failed), expired: Number(r.expired) }))))
    setFailedType(null)
  }, [since])

  const openFailed = (type: string) => {
    if (failedType === type) { setFailedType(null); return }
    setFailedType(type)
    supabase
      .from('push_logs')
      .select('user_id, status, status_code, error, created_at')
      .eq('type', type)
      .in('status', ['failed', 'expired'])
      .gte('created_at', since())
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => setFailedRows((data ?? []) as FailedRow[]))
  }

  const labels = new Map(users.map(u => [u.id, u]))
  const totals = pushRows.reduce((a, r) => ({ sent: a.sent + r.sent, bad: a.bad + r.failed + r.expired }), { sent: 0, bad: 0 })

  return (
    <div className="bg-white rounded-xl shadow p-4" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between mb-3 gap-2">
        <h2 className="text-sm font-semibold text-gray-700">⚙️ {he ? 'מצב Jobs מתוזמנים' : 'Scheduled jobs'}</h2>
        <button onClick={loadRuns} className="text-xs text-[#2d6a4f] hover:underline">🔄 {he ? 'רענן' : 'Refresh'}</button>
      </div>

      {/* Jobs */}
      <div className="divide-y divide-gray-50">
        {JOBS.map(j => {
          const jobRuns = runs.filter(r => r.job === j.job)
          const { h, lastCron, badAuth } = loaded ? health(jobRuns, j.lateAfterMin) : { h: 'pending' as Health, lastCron: null, badAuth: 0 }
          const open = openJob === j.job
          return (
            <div key={j.job} className="py-2">
              <button className="w-full flex items-center gap-2 text-start" onClick={() => setOpenJob(open ? null : j.job)}>
                <span className="text-base">{j.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-800">{he ? j.he : j.en} <span className="text-gray-400 font-normal">· {he ? j.everyHe : j.everyEn}</span></p>
                  <p className="text-[11px] text-gray-500 truncate">
                    {lastCron
                      ? <>{ago(lastCron.started_at, he)}{j.job !== 'monitor' && lastCron.status === 'ok' ? ` · ${countsText(lastCron.push_counts, he)}` : ''}</>
                      : (he ? 'עדיין אין הרצה מתוזמנת' : 'No scheduled run yet')}
                  </p>
                  {lastCron?.status === 'error' && lastCron.error && (
                    <p className="text-[11px] text-amber-700 truncate" title={lastCron.error}>{lastCron.error}</p>
                  )}
                  {badAuth > 0 && (
                    <p className="text-[11px] text-red-600">
                      {he ? `${badAuth} ניסיונות עם סיסמה שגויה – בדוק את Authorization ב-cron-job.org` : `${badAuth} calls with a wrong secret – check Authorization in cron-job.org`}
                    </p>
                  )}
                </div>
                <span className={`text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap ${BADGE[h].cls}`}>{he ? BADGE[h].he : BADGE[h].en}</span>
                <span className="text-gray-300 text-xs">{open ? '▲' : '▼'}</span>
              </button>

              {open && (
                <div className="mt-2 bg-gray-50 rounded-lg p-2 overflow-x-auto">
                  {jobRuns.length === 0 ? (
                    <p className="text-[11px] text-gray-400">{he ? 'אין הרצות ב-7 הימים האחרונים' : 'No runs in the last 7 days'}</p>
                  ) : (
                    <table className="w-full text-[11px]">
                      <thead>
                        <tr className="text-gray-400">
                          <th className="text-start font-medium pb-1">{he ? 'זמן' : 'Time'}</th>
                          <th className="text-start font-medium pb-1">{he ? 'מקור' : 'Source'}</th>
                          <th className="text-start font-medium pb-1">{he ? 'מצב' : 'Status'}</th>
                          <th className="text-start font-medium pb-1">{he ? 'משך' : 'Took'}</th>
                          <th className="text-start font-medium pb-1">{he ? 'פושים' : 'Pushes'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {jobRuns.slice(0, 20).map(r => (
                          <tr key={r.id} className="border-t border-gray-100 align-top">
                            <td className="py-1 text-gray-600 whitespace-nowrap">{new Date(r.started_at).toLocaleString(he ? 'he-IL' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                            <td className="py-1 text-gray-500">{r.trigger === 'cron' ? 'cron' : r.trigger === 'manual' ? (he ? 'ידני' : 'manual') : '?'}</td>
                            <td className={`py-1 ${RUN_STATUS[r.status]}`} title={r.error ?? ''}>
                              {r.status}{r.error && r.status !== 'ok' ? <span className="block text-gray-400 max-w-[180px] truncate">{r.error}</span> : null}
                            </td>
                            <td className="py-1 text-gray-500">{r.duration_ms != null ? `${(r.duration_ms / 1000).toFixed(1)}s` : '—'}</td>
                            <td className="py-1 text-gray-600">{r.status === 'ok' ? countsText(r.push_counts, he) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Push summary by type */}
      <div className="flex items-center justify-between mt-4 mb-2 gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-gray-600">
          📨 {he ? 'פושים שנשלחו' : 'Pushes sent'} <span className="text-gray-400 font-normal">· {totals.sent} {he ? 'הצליחו' : 'ok'}{totals.bad ? ` · ${totals.bad} ${he ? 'נכשלו' : 'failed'}` : ''}</span>
        </h3>
        <div className="flex gap-1">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setPeriod(p.key)}
              className={`text-[11px] px-2 py-0.5 rounded-full ${period === p.key ? 'bg-[#2d6a4f] text-white' : 'bg-gray-100 text-gray-600'}`}>
              {he ? p.he : p.en}
            </button>
          ))}
        </div>
      </div>
      {pushRows.length === 0 ? (
        <p className="text-xs text-gray-400">{he ? 'לא נשלחו פושים בתקופה הזו' : 'No pushes in this period'}</p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-gray-400">
              <th className="text-start font-medium pb-1">{he ? 'סוג' : 'Type'}</th>
              <th className="text-start font-medium pb-1">{he ? 'הצליחו' : 'Sent'}</th>
              <th className="text-start font-medium pb-1">{he ? 'נכשלו' : 'Failed'}</th>
              <th className="text-start font-medium pb-1">{he ? 'מנוי פג' : 'Expired'}</th>
            </tr>
          </thead>
          <tbody>
            {pushRows.map(r => (
              <React.Fragment key={r.type}>
                <tr className="border-t border-gray-50">
                  <td className="py-1.5 text-gray-700">{PUSH_TYPE[r.type]?.icon ?? '📨'} {PUSH_TYPE[r.type] ? (he ? PUSH_TYPE[r.type].he : PUSH_TYPE[r.type].en) : r.type}</td>
                  <td className="py-1.5 text-green-700">{r.sent}</td>
                  <td className="py-1.5">
                    {r.failed + r.expired > 0
                      ? <button onClick={() => openFailed(r.type)} className="text-red-600 underline">{r.failed}</button>
                      : <span className="text-gray-400">0</span>}
                  </td>
                  <td className="py-1.5 text-amber-600">{r.expired || <span className="text-gray-400">0</span>}</td>
                </tr>
                {failedType === r.type && (
                  <tr>
                    <td colSpan={4} className="pb-2">
                      <div className="bg-red-50 rounded-lg p-2 space-y-1">
                        {failedRows.length === 0 && <p className="text-[11px] text-gray-400">…</p>}
                        {failedRows.map((f, i) => {
                          const u = labels.get(f.user_id)
                          return (
                            <p key={i} className="text-[11px] text-gray-700">
                              <span className="text-gray-400">{new Date(f.created_at).toLocaleString(he ? 'he-IL' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                              {' · '}{u?.name || u?.email || f.user_id.slice(0, 8)}
                              {' · '}<span className={f.status === 'expired' ? 'text-amber-600' : 'text-red-600'}>{f.status}{f.status_code ? ` ${f.status_code}` : ''}</span>
                              {f.error ? <span className="text-gray-500"> · {f.error.slice(0, 120)}</span> : null}
                            </p>
                          )
                        })}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[10px] text-gray-400 mt-2">
        {he
          ? '"הצליחו" = שירות הפושים (גוגל/אפל) קיבל את ההודעה, לא בהכרח שהמשתמש ראה אותה · "מנוי פג" = המכשיר כבר לא רשום להתראות'
          : '"Sent" = accepted by the push service (Google/Apple), not necessarily seen · "Expired" = the device is no longer subscribed'}
      </p>
    </div>
  )
}

export default JobsStatusCard
