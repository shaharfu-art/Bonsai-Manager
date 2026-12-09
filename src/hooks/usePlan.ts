import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase-client'
import { useAuth } from '../contexts/AuthContext'

// 'trial' = first 30 days after sign-up (full access). Limits are enforced on the server
// (see migration 023); this hook only reflects them in the UI.
export type PlanType = 'trial' | 'free' | 'premium' | 'pro'

export interface PlanInfo {
  plan: PlanType
  /** Active-tree limit; 9999 = unlimited (kept for existing UI) */
  maxTrees: number
  treeCount: number
  canAddTree: boolean
  trialEndsAt: string | null
  /** Whole days left in the trial (0 when not in trial) */
  trialDaysLeft: number
  planExpiresAt: string | null
  /** Mentor questions left today; Infinity when unlimited */
  mentorQuestionsLeft: number
  loading: boolean
  refresh: () => void
}

// Display values — the real limits live in the DB functions tree_limit() / ai-insights
export const PLAN_LIMITS: Record<Exclude<PlanType, 'trial'>, { maxTrees: number; aiDailyLimit: number }> = {
  free: { maxTrees: 3, aiDailyLimit: 2 },
  premium: { maxTrees: 15, aiDailyLimit: Infinity },
  pro: { maxTrees: 9999, aiDailyLimit: Infinity },
}
export const TRIAL_DAYS = 30

// Plan pricing (for display only — USD)
export const PLAN_PRICING = {
  premium: { monthly: 3.99, yearly: 39.99 },
  pro: { monthly: 6.99, yearly: 69.99 },
}

interface MyPlanRow {
  plan: PlanType
  tree_limit: number | null
  tree_count: number
  trial_ends_at: string | null
  plan_expires_at: string | null
  mentor_questions_today: number
}

export function usePlan(): PlanInfo {
  const { user } = useAuth()
  const [row, setRow] = useState<(MyPlanRow & { fetchedAt: number }) | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    supabase.rpc('my_plan').then(({ data }) => {
      if (cancelled) return
      const r = (Array.isArray(data) ? data[0] : data) as MyPlanRow | undefined
      setRow(r ? { ...r, fetchedAt: Date.now() } : null)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [user, tick])

  const plan: PlanType = row?.plan ?? 'trial'
  const limit = row?.tree_limit ?? null
  const treeCount = Number(row?.tree_count ?? 0)
  const trialEndsAt = row?.trial_ends_at ?? null
  const trialDaysLeft = plan === 'trial' && trialEndsAt
    ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - (row?.fetchedAt ?? 0)) / 86_400_000))
    : 0
  const mentorQuestionsLeft = plan === 'free'
    ? Math.max(0, PLAN_LIMITS.free.aiDailyLimit - Number(row?.mentor_questions_today ?? 0))
    : Infinity

  return {
    plan,
    maxTrees: limit ?? 9999,
    treeCount,
    canAddTree: limit === null || treeCount < limit,
    trialEndsAt,
    trialDaysLeft,
    planExpiresAt: row?.plan_expires_at ?? null,
    mentorQuestionsLeft,
    loading: !!user && loading,
    refresh,
  }
}

/** Per-tree active / read-only status for the current user's trees */
export function useTreeStatus(): { readOnly: Set<string>; loading: boolean } {
  const { user } = useAuth()
  const [readOnly, setReadOnly] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    supabase.from('tree_status').select('tree_id, is_active').eq('user_id', user.id).then(({ data }) => {
      setReadOnly(new Set((data ?? []).filter(r => !r.is_active).map(r => r.tree_id as string)))
      setLoading(false)
    })
  }, [user])

  return { readOnly, loading: !!user && loading }
}

/** Friendly message for server-side plan errors (trigger / function responses) */
export function planErrorKind(err: unknown): 'trees' | 'read_only' | 'ai' | null {
  const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '')
  if (msg.includes('TREE_LIMIT_REACHED')) return 'trees'
  if (msg.includes('TREE_READ_ONLY')) return 'read_only'
  if (msg.includes('AI_LIMIT_REACHED')) return 'ai'
  return null
}
