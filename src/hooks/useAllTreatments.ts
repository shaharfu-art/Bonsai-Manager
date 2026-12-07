import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase-client'
import { useAuth } from '../contexts/AuthContext'
import { buildProjections, type CalendarTreatment, type AlertConfigRow } from '../lib/calendar-projections'

export type { CalendarTreatment } from '../lib/calendar-projections'

interface UseAllTreatmentsResult {
  treatments: CalendarTreatment[]
  loading: boolean
  error: string | null
  refresh: () => void
}

/**
 * Fetches ALL treatment logs for the current user across every tree, plus the
 * expected future occurrences from recurrence configs. Used by the calendar view. Read-only.
 */
export function useAllTreatments(targetUserId?: string): UseAllTreatmentsResult {
  const { user: authUser } = useAuth()
  // Admins can view another user's calendar; RLS "Admins read all ..." policies allow the reads
  const user = authUser ? { id: targetUserId ?? authUser.id } : null
  const userId = user?.id
  const [treatments, setTreatments] = useState<CalendarTreatment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAll = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      // Fetch all trees for this user to map names
      const { data: trees, error: treesErr } = await supabase
        .from('trees')
        .select('id, custom_name, species_free_text')
        .eq('user_id', user.id)

      if (treesErr) throw treesErr

      const treeNameMap = new Map<string, string>(
        (trees ?? []).map(t => [
          t.id as string,
          (t.custom_name as string) || (t.species_free_text as string) || '',
        ])
      )

      const treeIds = (trees ?? []).map(t => t.id as string)
      if (treeIds.length === 0) {
        setTreatments([])
        setLoading(false)
        return
      }

      // Logs and recurrence configs in parallel
      const [logsRes, configsRes] = await Promise.all([
        supabase
          .from('treatment_logs')
          .select('id, tree_id, treatment_date, treatment_type, notes, status')
          .in('tree_id', treeIds)
          .order('treatment_date', { ascending: true }),
        supabase
          .from('alert_configs')
          .select('id, tree_id, treatment_type, interval_days, snoozed_until, is_manual_only')
          .in('tree_id', treeIds),
      ])

      if (logsRes.error) throw logsRes.error
      // Configs are a bonus layer: if they fail, still show the real logs
      const configs = (configsRes.error ? [] : (configsRes.data ?? [])) as AlertConfigRow[]

      const mapped: CalendarTreatment[] = (logsRes.data ?? []).map((row: Record<string, unknown>) => ({
        id: row.id as string,
        tree_id: row.tree_id as string,
        tree_name: treeNameMap.get(row.tree_id as string) ?? '',
        treatment_date: row.treatment_date as string,
        treatment_type: row.treatment_type as string,
        notes: (row.notes as string) ?? null,
        status: ((row.status as string) ?? 'completed') as 'pending' | 'completed',
      }))

      setTreatments([...mapped, ...buildProjections(configs, mapped, treeNameMap)])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch treatments')
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  return { treatments, loading, error, refresh: fetchAll }
}
