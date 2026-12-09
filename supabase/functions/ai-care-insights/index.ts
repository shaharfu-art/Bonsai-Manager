import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { logPush } from '../_shared/push-log.ts'
import { normalizeLang } from '../_shared/lang.ts'
import { localHour, safeTz } from '../_shared/time.ts'
import { getSeasonInfo } from '../_shared/season.ts'
import { isPrefEnabled } from '../_shared/prefs.ts'
import { logAiUsage } from '../_shared/ai-usage.ts'
import { runTracked } from '../_shared/job-run.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')!
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!
const CRON_SECRET = Deno.env.get('CRON_SECRET') || ''

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
}

// Runs hourly (cron-job.org). Each user is handled once a day during 08:00–20:00 local time.
const SEND_FROM_HOUR = 8
const SEND_UNTIL_HOUR = 20
// < 24h so the daily check doesn't drift an hour later every day
const CHECK_EVERY_HOURS = 20

// Treatment types we care about (not watering)
const CARE_TYPES = ['fertilizing', 'branch_pruning', 'root_pruning', 'repotting', 'wiring', 'wire_removal']

serve((req) => runTracked('care_insights', req, handle))

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    // Auth
    const authHeader = req.headers.get('authorization') || ''
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

    let isAuthorized = false
    if (CRON_SECRET && authHeader === `Bearer ${CRON_SECRET}`) {
      isAuthorized = true
    }
    if (!isAuthorized && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '')
      const { data: { user } } = await supabase.auth.getUser(token)
      if (user) isAuthorized = true
    }
    if (!isAuthorized) return new Response('Unauthorized', { status: 401, headers: corsHeaders })

    // Send window (08:00–20:00) is checked per user in their local time zone

    // Get users with push subscriptions and trees
    const { data: users } = await supabase
      .from('user_profiles')
      .select('id, trees_city, trees_lat, last_care_insight_at, last_care_check_at, language, timezone, notification_prefs')
      .not('trees_lat', 'is', null)

    if (!users || users.length === 0) {
      return new Response(JSON.stringify({ message: 'No users', sent: 0 }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    let totalSent = 0

    let checked = 0

    for (const user of users) {
      // Cheap checks first, before any query or Gemini call
      if (!isPrefEnabled(user.notification_prefs, 'care_insight')) continue
      // Local send window (runs hourly; each user is handled during their local daytime)
      const h = localHour(user.timezone)
      if (h < SEND_FROM_HOUR || h >= SEND_UNTIL_HOUR) continue
      const tz = safeTz(user.timezone)

      // Throttle: max 1 care insight per week per user
      if (user.last_care_insight_at) {
        const lastSent = new Date(user.last_care_insight_at).getTime()
        const daysSinceLastInsight = (Date.now() - lastSent) / (1000 * 60 * 60 * 24)
        if (daysSinceLastInsight < 7) continue
      }

      // Throttle: ask Gemini at most once a day per user (even when the answer was NONE)
      if (user.last_care_check_at) {
        const hoursSinceCheck = (Date.now() - new Date(user.last_care_check_at).getTime()) / (1000 * 60 * 60)
        if (hoursSinceCheck < CHECK_EVERY_HOURS) continue
      }

      // Get user's push subscriptions
      const { data: subs } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', user.id)
      if (!subs || subs.length === 0) continue

      // Get user's trees
      const { data: trees } = await supabase
        .from('trees')
        .select('id, custom_name, species_free_text, age_years, style')
        .eq('user_id', user.id)
        .limit(10)

      if (!trees || trees.length === 0) continue

      const treeIds = trees.map(t => t.id)

      // Get last photo date per tree
      const { data: photoData } = await supabase
        .from('photos')
        .select('tree_id, created_at')
        .in('tree_id', treeIds)
        .order('created_at', { ascending: false })

      const lastPhotoMap: Record<string, string> = {}
      for (const p of photoData ?? []) {
        if (!lastPhotoMap[p.tree_id]) lastPhotoMap[p.tree_id] = p.created_at
      }

      // Get treatment history (last 12 months) for care types only
      const twelveMonthsAgo = new Date()
      twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12)

      const { data: treatments } = await supabase
        .from('treatment_logs')
        .select('tree_id, treatment_type, treatment_date')
        .in('tree_id', treeIds)
        .in('treatment_type', CARE_TYPES)
        .eq('status', 'completed')
        .gte('treatment_date', twelveMonthsAgo.toISOString().split('T')[0])
        .order('treatment_date', { ascending: false })

      // Build per-tree care summary
      const treeSummaries = trees.map(tree => {
        const treeTreatments = (treatments ?? []).filter(t => t.tree_id === tree.id)
        const lastByType: Record<string, string> = {}
        for (const t of treeTreatments) {
          if (!lastByType[t.treatment_type]) {
            lastByType[t.treatment_type] = t.treatment_date
          }
        }
        return {
          name: tree.custom_name,
          species: tree.species_free_text || 'unknown',
          age: tree.age_years,
          lastFertilizing: lastByType['fertilizing'] || 'never',
          lastBranchPruning: lastByType['branch_pruning'] || 'never',
          lastRootPruning: lastByType['root_pruning'] || 'never',
          lastRepotting: lastByType['repotting'] || 'never',
          lastWiring: lastByType['wiring'] || 'never',
          lastPhoto: lastPhotoMap[tree.id] ? lastPhotoMap[tree.id].split('T')[0] : 'never',
        }
      })

      // Ask Gemini for insight, in the user's language
      const lang = normalizeLang(user.language)
      const todayFormatted = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: tz })
      const seasonInfo = getSeasonInfo(user.trees_lat, tz)

      const prompt = `You are an expert bonsai advisor. Today is ${todayFormatted}. Season: ${seasonInfo.promptText}. Location: ${user.trees_city || 'unknown'}.

Here is the care history for this grower's trees (excluding watering):
${JSON.stringify(treeSummaries, null, 2)}

Based on the tree species, current season, and care history:
- Is there any tree that NEEDS attention right now (fertilizing, pruning, repotting, wiring) that hasn't been done in too long?
- Use the season given above (it already accounts for the hemisphere — do not infer it from the month):
  - Winter: most trees are dormant — less pruning/fertilizing needed.
  - Spring: growth season — pruning and fertilizing are important.
  - Summer: fertilizing continues but heavy pruning should wait.
  - Autumn: prepare for winter, possible repotting for some species.
  - Tropical climate: ignore the four seasons; reason from wet/dry season and the species.
- Also check lastPhoto — if a tree hasn't been photographed in 90+ days, suggest documenting progress.

If there is an important insight, write a SHORT push notification in ${lang === 'en' ? 'English' : 'Hebrew'} (max 140 chars) with actionable advice. Mention the specific tree name and what to do. You can combine care advice with a photo reminder if relevant.
If nothing urgent — respond with exactly: NONE`

      let insight: string | null = null
      try {
        const { GoogleGenAI } = await import('npm:@google/genai')
        const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY })
        const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: prompt })
        await logAiUsage(supabase, { userId: user.id, kind: 'care_insight', model: 'gemini-2.5-flash', usage: response.usageMetadata })
        const text = response.text?.trim() ?? ''
        if (text && text !== 'NONE' && !text.startsWith('NONE')) {
          insight = text.slice(0, 180)
        }
      } catch { /* Gemini failed: don't mark as checked, retry on the next run */ continue }

      // Gemini answered (insight or NONE): don't ask again for this user until tomorrow
      checked++
      await supabase.from('user_profiles').update({ last_care_check_at: new Date().toISOString() }).eq('id', user.id)

      if (!insight) continue

      // Send push
      const pushPayload = JSON.stringify({
        title: lang === 'en' ? '🌱 Care insight' : '🌱 תובנת טיפול',
        body: insight,
        icon: '/pwa-192x192.png',
        data: { url: '/dashboard' }
      })

      const webPush = await import('npm:web-push@3.6.7')
      webPush.setVapidDetails('mailto:noreply@bonsai-manager.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)

      for (const sub of subs) {
        try {
          const res = await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, pushPayload)
          totalSent++
          await logPush(supabase, { userId: user.id, subscriptionId: sub.id, type: 'care_insight', payload: pushPayload, statusCode: res.statusCode })
        } catch (e: any) {
          await logPush(supabase, { userId: user.id, subscriptionId: sub.id, type: 'care_insight', payload: pushPayload, error: e })
          if (e.statusCode === 404 || e.statusCode === 410) {
            await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
          }
        }
      }

      // Mark last insight sent
      await supabase.from('user_profiles').update({ last_care_insight_at: new Date().toISOString() }).eq('id', user.id)
    }

    return new Response(JSON.stringify({ message: 'Care insights complete', sent: totalSent, geminiChecks: checked, usersWithLocation: users.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
}
