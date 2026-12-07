import React from 'react'
import { fmtIls, fmtUsd, type AiKind, type AiUsageSummary } from '../hooks/useAiUsage'

const KIND_LABEL: Record<AiKind, { icon: string; he: string; en: string }> = {
  mentor: { icon: '🧑‍🏫', he: 'יועץ AI', en: 'AI mentor' },
  care_insight: { icon: '🌱', he: 'תובנות טיפול', en: 'Care insights' },
  weather: { icon: '🌦️', he: 'התראות מזג אוויר', en: 'Weather alerts' },
}

const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n))

const AiUsageCard: React.FC<{ summary: AiUsageSummary | null; isRtl: boolean }> = ({ summary, isRtl }) => {
  const he = isRtl
  if (!summary) return null
  const { thisMonth, lastMonth, byKind } = summary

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

      <p className="text-[10px] text-gray-400 mt-2">
        {he ? 'הנתונים נאספים מ-' : 'Tracking since '}{summary.since.toLocaleDateString()}
        {he ? ' · פלט כולל טוקני חשיבה · ₪ לפי שער משוער' : ' · output includes thinking tokens · ₪ at an approximate rate'}
      </p>
    </div>
  )
}

export default AiUsageCard
