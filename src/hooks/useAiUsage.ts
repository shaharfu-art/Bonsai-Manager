import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase-client'

// gemini-2.5-flash paid-tier prices (USD per 1M tokens). Thinking tokens are billed as output.
// Estimate only — the real charge is in Google AI Studio → Billing.
export const AI_PRICE_PER_M = { input: 0.30, output: 2.50 }
export const ILS_PER_USD = 3.7 // rough, for display only

export type AiKind = 'mentor' | 'mentor_overview' | 'care_insight' | 'weather'

export interface AiAgg {
  calls: number
  withImage: number
  inputTokens: number
  outputTokens: number // incl. thinking
  costUsd: number
}

const emptyAgg = (): AiAgg => ({ calls: 0, withImage: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 })

interface Row {
  user_id: string | null
  kind: AiKind
  has_image: boolean
  input_tokens: number
  output_tokens: number
  thinking_tokens: number
  created_at: string
}

export interface AiUsageSummary {
  thisMonth: AiAgg
  lastMonth: AiAgg
  byKind: Record<AiKind, AiAgg>
  byUser: Map<string, AiAgg> // this month
  since: Date // first row recorded (for "tracking since")
}

function add(agg: AiAgg, r: Row) {
  const out = (r.output_tokens ?? 0) + (r.thinking_tokens ?? 0)
  agg.calls++
  if (r.has_image) agg.withImage++
  agg.inputTokens += r.input_tokens ?? 0
  agg.outputTokens += out
  agg.costUsd += ((r.input_tokens ?? 0) * AI_PRICE_PER_M.input + out * AI_PRICE_PER_M.output) / 1_000_000
}

/** Admin-only: AI usage for the current and previous calendar month (RLS restricts to admins). */
export function useAiUsage(enabled: boolean) {
  const [summary, setSummary] = useState<AiUsageSummary | null>(null)

  useEffect(() => {
    if (!enabled) return
    const now = new Date()
    const startThis = new Date(now.getFullYear(), now.getMonth(), 1)
    const startLast = new Date(now.getFullYear(), now.getMonth() - 1, 1)

    supabase
      .from('ai_usage')
      .select('user_id, kind, has_image, input_tokens, output_tokens, thinking_tokens, created_at')
      .gte('created_at', startLast.toISOString())
      .order('created_at', { ascending: true })
      .limit(50000)
      .then(({ data }) => {
        const rows = (data ?? []) as Row[]
        const s: AiUsageSummary = {
          thisMonth: emptyAgg(),
          lastMonth: emptyAgg(),
          byKind: { mentor: emptyAgg(), mentor_overview: emptyAgg(), care_insight: emptyAgg(), weather: emptyAgg() },
          byUser: new Map(),
          since: rows.length ? new Date(rows[0].created_at) : now,
        }
        for (const r of rows) {
          if (new Date(r.created_at) >= startThis) {
            add(s.thisMonth, r)
            if (s.byKind[r.kind]) add(s.byKind[r.kind], r)
            if (r.user_id) {
              if (!s.byUser.has(r.user_id)) s.byUser.set(r.user_id, emptyAgg())
              add(s.byUser.get(r.user_id)!, r)
            }
          } else {
            add(s.lastMonth, r)
          }
        }
        setSummary(s)
      })
  }, [enabled])

  return summary
}

export const fmtUsd = (v: number) => (v < 0.01 && v > 0 ? '<$0.01' : `$${v.toFixed(2)}`)
export const fmtIls = (v: number) => {
  const ils = v * ILS_PER_USD
  return ils < 0.01 && ils > 0 ? '<₪0.01' : `₪${ils.toFixed(2)}`
}
