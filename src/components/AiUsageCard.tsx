import React from 'react'
import { fmtIls, fmtUsd, type AiKind, type AiUsageSummary } from '../hooks/useAiUsage'

const KIND_LABEL: Record<AiKind, { icon: string; he: string; en: string }> = {
  mentor: { icon: '🧑‍🏫', he: 'יועץ AI – שאלות', en: 'AI mentor – questions' },
  mentor_overview: { icon: '📋', he: 'יועץ AI – סיכום אוטומטי', en: 'AI mentor – auto summary' },
  care_insight: { icon: '🌱', he: 'תובנות טיפול', en: 'Care insights' },
  weather: { icon: '🌦️', he: 'התראות מזג אוויר', en: 'Weather alerts' },
}

const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n))

interface UserLabel { id: string; name: string; email: string | null }

const AiUsageCard: React.FC<{ summary: AiUsageSummary | null; isRtl: boolean; users: UserLabel[] }> = ({ summary, isRtl, users }) => {
  const he = isRtl
  if (!summary) return null
  const { thisMonth, lastMonth, byKind } = summary

  // Top 10 users by estimated cost this month
  const labels = new Map(users.map(u => [u.id, u]))
  const top = [...summary.byUser.entries()]
    .sort((a, b) => b[1].costUsd - a[1].costUsd)
    .slice(0, 10)

  return (
    <div className="bg-white rounded-xl shadow p-4" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-gray-700">🤖 {he ? 'שימוש ב-AI – החודש' : 'AI usage – this month'}</h2>
        <span className="text-[10px] text-gray-400">
          {he ? 'הערכה לפי טוקנים · החיוב בפועל ב-Google AI Studio' : 'Token-based estimate · actual charge in Google AI Studio'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div>
          <p className="text-2xl font-bold text-indigo-600">{thisMonth.calls}</p>
          <p className="text-[11px] text-gray-500">{he ? 'קריאות' : 'calls'}</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-indigo-600">{fmtIls(thisMonth.costUsd)}</p>
          <p className="text-[11px] text-gray-500">{fmtUsd(thisMonth.costUsd)}</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-gray-500">{fmtIls(lastMonth.costUsd)}</p>
          <p className="text-[11px] text-gray-500">{he ? `חודש קודם · ${lastMonth.calls} קריאות` : `last month · ${lastMonth.calls} calls`}</p>
        </div>
      </div>

      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-400">
            <th className="text-start font-medium pb-1">{he ? 'סוג' : 'Type'}</th>
            <th className="text-start font-medium pb-1">{he ? 'קריאות' : 'Calls'}</th>
            <th className="text-start font-medium pb-1">{he ? 'עם תמונה' : 'With image'}</th>
            <th className="text-start font-medium pb-1">{he ? 'טוקנים (קלט / פלט)' : 'Tokens (in / out)'}</th>
            <th className="text-start font-medium pb-1">{he ? 'עלות' : 'Cost'}</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(KIND_LABEL) as AiKind[]).map(k => (
            <tr key={k} className="border-t border-gray-50">
              <td className="py-1.5 text-gray-700">{KIND_LABEL[k].icon} {he ? KIND_LABEL[k].he : KIND_LABEL[k].en}</td>
              <td className="py-1.5 text-gray-700">{byKind[k].calls}</td>
              <td className="py-1.5 text-gray-500">{k === 'mentor' ? byKind[k].withImage : '—'}</td>
              <td className="py-1.5 text-gray-500">{fmtTokens(byKind[k].inputTokens)} / {fmtTokens(byKind[k].outputTokens)}</td>
              <td className="py-1.5 text-gray-700">{fmtIls(byKind[k].costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Top users by cost */}
      <h3 className="text-xs font-semibold text-gray-600 mt-4 mb-1">
        💸 {he ? 'המשתמשים שעולים הכי הרבה – החודש' : 'Most expensive users – this month'}
      </h3>
      {top.length === 0 ? (
        <p className="text-xs text-gray-400">{he ? 'עדיין אין נתונים החודש' : 'No data yet this month'}</p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-gray-400">
              <th className="text-start font-medium pb-1">#</th>
              <th className="text-start font-medium pb-1">{he ? 'משתמש' : 'User'}</th>
              <th className="text-start font-medium pb-1">{he ? 'קריאות' : 'Calls'}</th>
              <th className="text-start font-medium pb-1">{he ? 'תמונות' : 'Images'}</th>
              <th className="text-start font-medium pb-1">{he ? 'עלות' : 'Cost'}</th>
              <th className="text-start font-medium pb-1">{he ? 'מהסה"כ' : 'Share'}</th>
            </tr>
          </thead>
          <tbody>
            {top.map(([userId, agg], i) => {
              const u = labels.get(userId)
              const share = thisMonth.costUsd > 0 ? (agg.costUsd / thisMonth.costUsd) * 100 : 0
              return (
                <tr key={userId} className="border-t border-gray-50">
                  <td className="py-1.5 text-gray-400">{i + 1}</td>
                  <td className="py-1.5 text-gray-700 max-w-[160px] truncate" title={u?.email ?? userId}>
                    {u?.name || u?.email || userId.slice(0, 8)}
                  </td>
                  <td className="py-1.5 text-gray-700">{agg.calls}</td>
                  <td className="py-1.5 text-gray-500">{agg.withImage}</td>
                  <td className="py-1.5 text-gray-700">{fmtIls(agg.costUsd)}</td>
                  <td className="py-1.5">
                    <div className="flex items-center gap-1.5">
                      <div className="w-14 bg-gray-100 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${share}%` }} />
                      </div>
                      <span className="text-gray-500">{share.toFixed(0)}%</span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <p className="text-[10px] text-gray-400 mt-2">
        {he ? 'הנתונים נאספים מ-' : 'Tracking since '}{summary.since.toLocaleDateString()}
        {he ? ' · פלט כולל טוקני חשיבה · ₪ לפי שער משוער' : ' · output includes thinking tokens · ₪ at an approximate rate'}
      </p>
    </div>
  )
}

export default AiUsageCard
