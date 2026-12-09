import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import Layout from '../components/Layout'
import { useUserProfile } from '../hooks/useUserProfile'
import { supabase } from '../lib/supabase-client'

interface PushLog {
  id: string
  user_id: string
  subscription_id: string | null
  type: string
  title: string | null
  body: string | null
  url: string | null
  status: 'sent' | 'failed' | 'expired'
  status_code: number | null
  error: string | null
  created_at: string
}

const STATUS_STYLE: Record<PushLog['status'], string> = {
  sent: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
  expired: 'bg-amber-100 text-amber-700',
}

const TYPE_ICON: Record<string, string> = {
  treatment_due: '🌿',
  weather: '🌦️',
  care_insight: '🌱',
  friend_request: '🤝',
  community_share: '🌳',
  test: '🧪',
  admin_alert: '🛎️',
  trial_reminder: '⏳',
}

const AdminPushLogsPage: React.FC = () => {
  const { i18n } = useTranslation()
  const isRtl = i18n.language === 'he'
  const navigate = useNavigate()
  const { userId } = useParams<{ userId: string }>()
  const { isAdmin, loading: profileLoading } = useUserProfile()

  const [logs, setLogs] = useState<PushLog[]>([])
  const [userName, setUserName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<'all' | PushLog['status']>('all')
  const [selected, setSelected] = useState<PushLog | null>(null)

  useEffect(() => {
    if (!userId || !isAdmin) return
    let cancelled = false
    ;(async () => {
      setLoading(true)
      const [logsRes, profileRes] = await Promise.all([
        supabase.from('push_logs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
        supabase.from('user_profiles').select('display_name, email').eq('id', userId).single(),
      ])
      if (cancelled) return
      if (logsRes.error) setError(logsRes.error.message)
      else setLogs((logsRes.data ?? []) as PushLog[])
      setUserName(profileRes.data?.display_name || profileRes.data?.email || '')
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [userId, isAdmin])

  if (!profileLoading && !isAdmin) {
    return (
      <Layout>
        <div className="text-center py-20 text-red-600">⛔ {isRtl ? 'אין גישה' : 'No access'}</div>
      </Layout>
    )
  }

  const visible = statusFilter === 'all' ? logs : logs.filter(l => l.status === statusFilter)

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-4" dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <button onClick={() => navigate('/admin')} className="text-xs text-[#2d6a4f] hover:underline">
              {isRtl ? '→ חזרה לניהול' : '← Back to admin'}
            </button>
            <h1 className="text-lg font-bold text-gray-800">
              📨 {isRtl ? 'הודעות פוש' : 'Push messages'}{userName ? ` — ${userName}` : ''}
            </h1>
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            className="border border-gray-300 rounded-lg px-2 py-1 text-xs"
          >
            <option value="all">{isRtl ? 'כל הסטטוסים' : 'All statuses'}</option>
            <option value="sent">sent</option>
            <option value="failed">failed</option>
            <option value="expired">expired</option>
          </select>
        </div>

        {loading ? (
          <div className="text-center py-16 text-gray-400">…</div>
        ) : error ? (
          <div className="text-center py-16 text-red-600 text-sm">{error}</div>
        ) : visible.length === 0 ? (
          <div className="text-center py-16 text-gray-400 text-sm">{isRtl ? 'אין הודעות' : 'No messages'}</div>
        ) : (
          <div className="bg-white rounded-xl shadow overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr className="text-xs text-gray-500">
                  <th className="px-3 py-2 text-start">{isRtl ? 'זמן' : 'Time'}</th>
                  <th className="px-3 py-2 text-start">{isRtl ? 'סוג' : 'Type'}</th>
                  <th className="px-3 py-2 text-start">{isRtl ? 'כותרת' : 'Title'}</th>
                  <th className="px-3 py-2 text-start">{isRtl ? 'תוכן' : 'Body'}</th>
                  <th className="px-3 py-2 text-start">{isRtl ? 'סטטוס' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(log => (
                  <tr key={log.id} onClick={() => setSelected(log)} className="border-t border-gray-50 hover:bg-gray-50 cursor-pointer">
                    <td className="px-3 py-2 text-xs text-gray-500 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap" title={log.type}>{TYPE_ICON[log.type] ?? '🔔'} {log.type}</td>
                    <td className="px-3 py-2 text-xs text-gray-700 max-w-[180px] truncate">{log.title ?? '—'}</td>
                    <td className="px-3 py-2 text-xs text-gray-600 max-w-[260px] truncate">{log.body ?? '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${STATUS_STYLE[log.status]}`}>
                        {log.status}{log.status_code ? ` ${log.status_code}` : ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setSelected(null)}>
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] overflow-y-auto p-5 space-y-3"
            dir={isRtl ? 'rtl' : 'ltr'}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-bold text-gray-800">{selected.title ?? '—'}</h2>
              <button onClick={() => setSelected(null)} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{selected.body ?? '—'}</p>
            <dl className="text-xs grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-gray-600">
              <dt className="font-semibold">{isRtl ? 'זמן' : 'Time'}</dt>
              <dd>{new Date(selected.created_at).toLocaleString()}</dd>
              <dt className="font-semibold">{isRtl ? 'סוג' : 'Type'}</dt>
              <dd>{TYPE_ICON[selected.type] ?? '🔔'} {selected.type}</dd>
              <dt className="font-semibold">{isRtl ? 'סטטוס' : 'Status'}</dt>
              <dd>
                <span className={`font-bold px-2 py-0.5 rounded ${STATUS_STYLE[selected.status]}`}>{selected.status}</span>
                {selected.status_code ? ` (HTTP ${selected.status_code})` : ''}
              </dd>
              <dt className="font-semibold">URL</dt>
              <dd className="break-all">{selected.url ?? '—'}</dd>
              <dt className="font-semibold">{isRtl ? 'שגיאה' : 'Error'}</dt>
              <dd className="break-all">{selected.error ?? '—'}</dd>
              <dt className="font-semibold">{isRtl ? 'מנוי' : 'Subscription'}</dt>
              <dd className="break-all">{selected.subscription_id ?? (isRtl ? 'נמחק' : 'deleted')}</dd>
            </dl>
          </div>
        </div>
      )}
    </Layout>
  )
}

export default AdminPushLogsPage
