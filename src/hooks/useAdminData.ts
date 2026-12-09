import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase-client'

export interface AdminStats {
  totalUsers: number
  totalTrees: number
  totalTreatments: number
  totalPhotos: number
  newUsersThisWeek: number
  treatmentsThisWeek: number
  topSpecies: { name: string; count: number }[]
  treatmentDistribution: { type: string; count: number }[]
  treatmentsTimeline: { date: string; count: number }[]
}

export interface AdminUser {
  id: string
  email: string
  full_name: string | null
  display_name: string | null
  avatar_url: string | null
  created_at: string
  last_sign_in_at: string | null
  last_seen_at: string | null
  last_user_agent: string | null
  plan: string
  plan_expires_at: string | null
  payment_provider: string | null
  trial_ends_at: string | null
  role: string
  tree_count: number
  max_trees: number
  trees_city: string | null
  friends_count: number
}

export function useAdminData() {
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      // Fetch counts
      const [treesRes, treatmentsRes, photosRes, profilesRes] = await Promise.all([
        supabase.from('trees').select('id, user_id, species_id', { count: 'exact', head: false }),
        supabase.from('treatment_logs').select('id, treatment_date, treatment_type', { count: 'exact', head: false }),
        supabase.from('photos').select('id', { count: 'exact', head: true }),
        supabase.from('user_profiles').select('*'),
      ])

      const trees = treesRes.data ?? []
      const treatments = treatmentsRes.data ?? []
      const profiles = profilesRes.data ?? []

      // New users this week
      const weekAgo = new Date()
      weekAgo.setDate(weekAgo.getDate() - 7)
      const newUsersThisWeek = profiles.filter(p => new Date(p.created_at) > weekAgo).length

      // Treatments this week
      const treatmentsThisWeek = treatments.filter(t => new Date(t.treatment_date) > weekAgo).length

      // Top species
      const speciesCount: Record<string, number> = {}
      for (const tree of trees) {
        const key = tree.species_id ?? 'unknown'
        speciesCount[key] = (speciesCount[key] ?? 0) + 1
      }

      // Fetch species names
      const speciesIds = Object.keys(speciesCount).filter(k => k !== 'unknown')
      let speciesNames: Record<string, string> = {}
      if (speciesIds.length > 0) {
        const { data: speciesData } = await supabase
          .from('species')
          .select('id, name_en')
          .in('id', speciesIds)
        for (const s of speciesData ?? []) {
          speciesNames[s.id] = s.name_en
        }
      }

      const topSpecies = Object.entries(speciesCount)
        .map(([id, count]) => ({ name: speciesNames[id] ?? 'Other', count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)

      // Treatment distribution by type
      const treatmentTypeCount: Record<string, number> = {}
      for (const t of treatments) {
        const type = (t as { treatment_type?: string }).treatment_type ?? 'other'
        treatmentTypeCount[type] = (treatmentTypeCount[type] ?? 0) + 1
      }
      const treatmentDistribution = Object.entries(treatmentTypeCount)
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count)

      // Treatments timeline (last 30 days, grouped by day)
      const thirtyDaysAgo = new Date()
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
      const dayCountMap: Record<string, number> = {}
      for (let i = 0; i < 30; i++) {
        const d = new Date()
        d.setDate(d.getDate() - (29 - i))
        dayCountMap[d.toISOString().split('T')[0]] = 0
      }
      for (const t of treatments) {
        const date = (t as { treatment_date: string }).treatment_date
        if (date && dayCountMap[date] !== undefined) {
          dayCountMap[date]++
        }
      }
      const treatmentsTimeline = Object.entries(dayCountMap)
        .map(([date, count]) => ({ date, count }))

      // Tree count per user
      const treeCountByUser: Record<string, number> = {}
      for (const tree of trees) {
        treeCountByUser[tree.user_id] = (treeCountByUser[tree.user_id] ?? 0) + 1
      }

      // Friend count per user
      const friendCountByUser: Record<string, number> = {}
      const { data: friendRequests } = await supabase
        .from('friend_requests')
        .select('from_user_id, to_user_id')
        .eq('status', 'accepted')
      for (const fr of friendRequests ?? []) {
        friendCountByUser[fr.from_user_id] = (friendCountByUser[fr.from_user_id] ?? 0) + 1
        friendCountByUser[fr.to_user_id] = (friendCountByUser[fr.to_user_id] ?? 0) + 1
      }

      // Build user list from user_profiles (secure, with RLS)
      const { data: viewUsers } = await supabase
        .from('user_profiles')
        .select('*')

      const adminUsers: AdminUser[] = (viewUsers ?? []).map((u: Record<string, unknown>) => ({
        id: u.id as string,
        email: (u.email as string) ?? '',
        full_name: (u.full_name as string) ?? null,
        display_name: (u.display_name as string) ?? null,
        avatar_url: (u.avatar_url as string) ?? null,
        created_at: (u.created_at as string) ?? '',
        last_sign_in_at: (u.last_sign_in_at as string) ?? null,
        last_seen_at: (u.last_seen_at as string) ?? null,
        last_user_agent: (u.last_user_agent as string) ?? null,
        plan: (u.plan as string) ?? 'free',
        plan_expires_at: (u.plan_expires_at as string) ?? null,
        payment_provider: (u.payment_provider as string) ?? null,
        trial_ends_at: (u.trial_ends_at as string) ?? null,
        role: (u.role as string) ?? 'user',
        tree_count: treeCountByUser[(u.id as string)] ?? 0,
        max_trees: (u.max_trees as number) ?? 100,
        trees_city: (u.trees_city as string) ?? null,
        friends_count: friendCountByUser[(u.id as string)] ?? 0,
      }))

      setStats({
        totalUsers: profiles.length,
        totalTrees: trees.length,
        totalTreatments: treatments.length,
        totalPhotos: photosRes.count ?? 0,
        newUsersThisWeek,
        treatmentsThisWeek,
        topSpecies,
        treatmentDistribution,
        treatmentsTimeline,
      })

      setUsers(adminUsers)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch admin data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  const updateUserRole = async (userId: string, role: 'admin' | 'user') => {
    const { error } = await supabase
      .from('user_profiles')
      .update({ role })
      .eq('id', userId)
    if (!error) {
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, role } : u))
    }
    return !error
  }

  const updateUserLimits = async (userId: string, maxTrees: number) => {
    const { error } = await supabase
      .from('user_profiles')
      .update({ max_trees: maxTrees })
      .eq('id', userId)
    if (!error) {
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, max_trees: maxTrees } : u))
    }
    return !error
  }

  /**
   * Admin: grant a plan without payment (or revoke back to free).
   * expiresAt = null → no end date. Marked payment_provider='admin_grant'.
   */
  const grantPlan = async (userId: string, plan: 'free' | 'premium' | 'pro', expiresAt: string | null) => {
    const fields = plan === 'free'
      ? { plan: 'free', plan_expires_at: null, payment_provider: null }
      : { plan, plan_expires_at: expiresAt, payment_provider: 'admin_grant' }
    const { error } = await supabase.from('user_profiles').update(fields).eq('id', userId)
    if (!error) setUsers(prev => prev.map(u => u.id === userId ? { ...u, ...fields } : u))
    return error?.message ?? null
  }

  /** Admin: set (extend or end) the user's free-trial end date */
  const setTrialEnd = async (userId: string, trialEndsAt: string) => {
    // Clearing the reminder lets the "trial ends in 3 days" push fire again for the new date
    const { error } = await supabase.from('user_profiles')
      .update({ trial_ends_at: trialEndsAt, trial_reminder_sent_at: null }).eq('id', userId)
    if (!error) setUsers(prev => prev.map(u => u.id === userId ? { ...u, trial_ends_at: trialEndsAt } : u))
    return error?.message ?? null
  }

  return { stats, users, loading, error, updateUserRole, updateUserLimits, grantPlan, setTrialEnd, refetch: fetchData }
}
