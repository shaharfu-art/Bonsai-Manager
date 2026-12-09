// Supabase Edge Function: send-push-notifications
// Triggered by cron-job.org every hour; each user is notified from 08:00 in their local time zone
// Checks for due/upcoming treatments and sends Web Push notifications

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { logPush } from '../_shared/push-log.ts'
import { getUserLanguages } from '../_shared/lang.ts'
import { localHour } from '../_shared/time.ts'
import { isPrefEnabled } from '../_shared/prefs.ts'
import { runTracked } from '../_shared/job-run.ts'

// Treatment reminders go out from 08:00 local time, never during quiet hours (22:00+)
const SEND_FROM_HOUR = 8
const SEND_UNTIL_HOUR = 22

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!
const CRON_SECRET = Deno.env.get('CRON_SECRET') || ''

serve((req) => runTracked('push', req, handle))

async function handle(req: Request): Promise<Response> {
  // Verify the request is from our cron job
  const authHeader = req.headers.get('authorization')
  if (CRON_SECRET && authHeader !== `Bearer ${CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  // Retention: this runs on a schedule, so drop push logs older than 2 months here
  const { error: cleanupErr } = await supabase.rpc('cleanup_push_logs')
  if (cleanupErr) console.warn('cleanup_push_logs failed:', cleanupErr.message)
  // AI usage meter: keep 6 months
  const { error: aiCleanupErr } = await supabase.rpc('cleanup_ai_usage')
  if (aiCleanupErr) console.warn('cleanup_ai_usage failed:', aiCleanupErr.message)

  // Trial ending soon: one push 3 days before the end (independent of treatment reminders)
  let trialReminders = 0
  try {
    trialReminders = await sendTrialReminders(supabase)
  } catch (e) {
    console.warn('Trial reminders failed:', e)
  }

  try {
    // 1. Get all alert configs
    const { data: allConfigs, error: configErr } = await supabase
      .from('alert_configs')
      .select('*')
      .eq('is_manual_only', false)

    if (configErr) throw configErr
    if (!allConfigs || allConfigs.length === 0) {
      return new Response(JSON.stringify({ sent: 0, trialReminders, message: 'No alert configs' }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Local send window: this runs hourly; each user is handled once it's 08:00–21:59 in their
    // own time zone. The 2-day last_push_sent_at throttle prevents repeats on later runs.
    const configUserIds = [...new Set(allConfigs.map(c => c.user_id))]
    const { data: tzRows } = await supabase.from('user_profiles').select('id, timezone, notification_prefs').in('id', configUserIds)
    const tzMap = new Map((tzRows ?? []).map(r => [r.id, r.timezone]))
    const prefsMap = new Map((tzRows ?? []).map(r => [r.id, r.notification_prefs]))
    const configs = allConfigs.filter(c => {
      // User turned off treatment reminders
      if (!isPrefEnabled(prefsMap.get(c.user_id), 'treatment_due')) return false
      const h = localHour(tzMap.get(c.user_id))
      return h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR
    })
    // No reminders for read-only trees (beyond the plan's tree limit after the trial)
    const configTreeIds = [...new Set(configs.map(c => c.tree_id))]
    const { data: statusRows } = configTreeIds.length
      ? await supabase.from('tree_status').select('tree_id, is_active').in('tree_id', configTreeIds)
      : { data: [] as Array<{ tree_id: string; is_active: boolean }> }
    const activeTree = new Map((statusRows ?? []).map(r => [r.tree_id, r.is_active]))
    for (let i = configs.length - 1; i >= 0; i--) {
      if (activeTree.get(configs[i].tree_id) === false) configs.splice(i, 1)
    }

    if (configs.length === 0) {
      return new Response(JSON.stringify({ sent: 0, trialReminders, message: 'No users in local send window (or reminders turned off)' }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 2. Get latest treatment per tree+type
    const { data: logs } = await supabase
      .from('treatment_logs')
      .select('tree_id, treatment_type, treatment_date, user_id')
      .order('treatment_date', { ascending: false })

  // 3. Get all trees for names
    const { data: trees } = await supabase.from('trees').select('id, custom_name, user_id')
    const treeMap = new Map((trees ?? []).map(t => [t.id, t]))

    // Cover photos (signed URLs) only for trees that get a notification in this run
    const coverPhotoMap = new Map<string, string>()
    const loadCoverPhotos = async (treeIds: string[]) => {
    if (treeIds.length > 0) {
      const { data: coverPhotos } = await supabase
        .from('photos')
        .select('tree_id, storage_path, is_cover')
        .in('tree_id', treeIds)
        .order('is_cover', { ascending: false })
        .order('created_at', { ascending: false })

      if (coverPhotos) {
        // Pick the first photo per tree (is_cover=true first, then newest)
        const seen = new Set<string>()
        for (const photo of coverPhotos) {
          if (seen.has(photo.tree_id)) continue
          seen.add(photo.tree_id)
          // Create signed URL
          const { data: signedData } = await supabase.storage
            .from('bonsai-photos')
            .createSignedUrl(photo.storage_path, 3600)
          if (signedData?.signedUrl) {
            coverPhotoMap.set(photo.tree_id, signedData.signedUrl)
          }
        }
      }
    }
    }

    // 4. Compute who needs notifications
    const today = new Date()
    const todayStr = today.toISOString().split('T')[0]
    const notifications: Array<{ user_id: string; tree_id: string; treatment_type: string; url: string; image: string | null; config_id: string }> = []

    // Treatment type translations
    const treatmentNames: Record<string, Record<string, string>> = {
      he: {
        watering: 'השקיה', fertilizing: 'דישון', branch_pruning: 'גיזום ענפים',
        root_pruning: 'גיזום שורשים', wiring: 'עיצוב / חיווט', wire_removal: 'הסרת חיווט',
        repotting: 'שתילה מחדש', pest_treatment: 'טיפול במזיקים', shading: 'הצללה',
        sun_exposure: 'חשיפה לשמש', winter_dormancy: 'מנוחת חורף', other: 'אחר',
      },
      en: {
        watering: 'Watering', fertilizing: 'Fertilizing', branch_pruning: 'Branch Pruning',
        root_pruning: 'Root Pruning', wiring: 'Wiring', wire_removal: 'Wire Removal',
        repotting: 'Repotting', pest_treatment: 'Pest Treatment', shading: 'Shading',
        sun_exposure: 'Sun Exposure', winter_dormancy: 'Winter Dormancy', other: 'Other',
      },
    }
    const dueText: Record<string, string> = { he: 'הגיע הזמן!', en: 'is due!' }

    for (const config of configs) {
      const tree = treeMap.get(config.tree_id)
      if (!tree) continue

      let isDue = false

      if (config.snoozed_until) {
        const dueDate = new Date(config.snoozed_until)
        const diffDays = Math.ceil((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
        isDue = diffDays <= 0
      } else if (config.interval_days && config.interval_days > 0) {
        const lastLog = (logs ?? []).find(
          l => l.tree_id === config.tree_id && l.treatment_type === config.treatment_type && l.user_id === config.user_id
        )
        const lastDate = lastLog ? new Date(lastLog.treatment_date) : new Date(0)
        const nextDue = new Date(lastDate.getTime() + config.interval_days * 24 * 60 * 60 * 1000)
        const diffDays = Math.ceil((nextDue.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
        isDue = diffDays <= 0
      }

      if (isDue) {
        // Skip if treatment was done today
        const lastLogToday = (logs ?? []).find(
          l => l.tree_id === config.tree_id && l.treatment_type === config.treatment_type && l.treatment_date === todayStr
        )
        if (lastLogToday) continue

        // Throttle: only send push again after 2 days since last push
        if (config.last_push_sent_at) {
          const lastPush = new Date(config.last_push_sent_at)
          const daysSinceLastPush = (today.getTime() - lastPush.getTime()) / (1000 * 60 * 60 * 24)
          if (daysSinceLastPush < 2) continue
        }

        notifications.push({
          user_id: config.user_id,
          tree_id: config.tree_id,
          treatment_type: config.treatment_type,
          url: `/trees/${config.tree_id}`,
          image: null, // filled in below, only for users who have a push subscription
          config_id: config.id,
        })
      }
    }

    if (notifications.length === 0) {
      return new Response(JSON.stringify({ sent: 0, message: 'No due alerts' }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // 5. Get push subscriptions for affected users
    const userIds = [...new Set(notifications.map(n => n.user_id))]
    const { data: subscriptions } = await supabase
      .from('push_subscriptions')
      .select('*')
      .in('user_id', userIds)

    if (!subscriptions || subscriptions.length === 0) {
      return new Response(JSON.stringify({ sent: 0, message: 'No push subscriptions' }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Language per user comes from user_profiles (synced from the app)
    const userLangs = await getUserLanguages(supabase, userIds)

    // Tree cover images, only for notifications that can actually be delivered
    const subscribedUsers = new Set(subscriptions.map(s => s.user_id))
    await loadCoverPhotos([...new Set(notifications.filter(n => subscribedUsers.has(n.user_id)).map(n => n.tree_id))])
    for (const n of notifications) n.image = coverPhotoMap.get(n.tree_id) ?? null

    // 6. Send Web Push notifications
    let sentCount = 0
    for (const notif of notifications) {
      const userSubs = subscriptions.filter(s => s.user_id === notif.user_id)
      const tree = treeMap.get(notif.tree_id)
      const treeName = tree?.custom_name ?? ''
      let pushSentForThisNotif = false

      for (const sub of userSubs) {
        let pushPayload = ''
        try {
          const lang = userLangs.get(notif.user_id) ?? 'he'
          const treatmentLabel = treatmentNames[lang]?.[notif.treatment_type] ?? notif.treatment_type
          const body = lang === 'he'
            ? `${treatmentLabel} — ${dueText.he}`
            : `${treatmentLabel} ${dueText.en}`

          pushPayload = JSON.stringify({
            title: `🌿 ${treeName}`,
            body,
            url: notif.url,
            icon: notif.image || '/favicon.svg',
            image: notif.image,
          })

          const response = await sendWebPush(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            pushPayload,
            VAPID_PUBLIC_KEY,
            VAPID_PRIVATE_KEY
          )

          await logPush(supabase, { userId: notif.user_id, subscriptionId: sub.id, type: 'treatment_due', payload: pushPayload, statusCode: response.status })
          if (response.ok) {
            sentCount++
            pushSentForThisNotif = true
          } else if (response.status === 410) {
            await supabase.from('push_subscriptions').delete().eq('id', sub.id)
          }
        } catch (err) {
          console.error('Push send error:', err)
          await logPush(supabase, { userId: notif.user_id, subscriptionId: sub.id, type: 'treatment_due', payload: pushPayload, error: err })
        }
      }

      // Update last_push_sent_at so we don't spam again for 2 days
      if (pushSentForThisNotif) {
        await supabase
          .from('alert_configs')
          .update({ last_push_sent_at: new Date().toISOString() })
          .eq('id', notif.config_id)
      }
    }

    return new Response(JSON.stringify({ sent: sentCount, total: notifications.length, trialReminders }), {
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Edge function error:', err)
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

// ── Trial ending reminder ──────────────────────────────────
// Users whose trial ends in 2–3 days, not yet reminded, without an active paid plan,
// handled during their local send window. Marked as reminded even without a push subscription.
async function sendTrialReminders(supabase: any): Promise<number> {
  const now = Date.now()
  const from = new Date(now + 2 * 24 * 3600 * 1000).toISOString()
  const to = new Date(now + 3 * 24 * 3600 * 1000).toISOString()
  const { data: users } = await supabase
    .from('user_profiles')
    .select('id, timezone, plan, plan_expires_at')
    .is('trial_reminder_sent_at', null)
    .gte('trial_ends_at', from)
    .lte('trial_ends_at', to)
  const due = (users ?? []).filter((u: any) => {
    const paid = (u.plan === 'premium' || u.plan === 'pro') && (!u.plan_expires_at || new Date(u.plan_expires_at).getTime() > now)
    const h = localHour(u.timezone)
    return !paid && h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR
  })
  if (due.length === 0) return 0

  const ids = due.map((u: any) => u.id)
  const [langs, { data: subs }, { data: trees }] = await Promise.all([
    getUserLanguages(supabase, ids),
    supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', ids),
    supabase.from('trees').select('user_id').in('user_id', ids),
  ])
  const treeCount = new Map<string, number>()
  for (const t of trees ?? []) treeCount.set(t.user_id, (treeCount.get(t.user_id) ?? 0) + 1)

  let sent = 0
  for (const userId of ids) {
    const lang = langs.get(userId) ?? 'he'
    const many = (treeCount.get(userId) ?? 0) > 3
    const payload = JSON.stringify({
      title: lang === 'en' ? '🌳 Your free trial ends in 3 days' : '🌳 תקופת הניסיון שלך מסתיימת בעוד 3 ימים',
      body: many
        ? (lang === 'en'
            ? 'After that, the free plan keeps 3 trees active. Upgrade to keep all your trees active.'
            : 'אחר כך התוכנית החינמית כוללת 3 עצים פעילים. שדרג כדי לשמור על כל העצים פעילים.')
        : (lang === 'en'
            ? 'After that, the free plan includes up to 3 trees and 2 AI questions a day.'
            : 'אחר כך התוכנית החינמית כוללת עד 3 עצים ו-2 שאלות AI ביום.'),
      icon: '/pwa-192x192.png',
      url: '/settings',
    })
    for (const sub of (subs ?? []).filter((s: any) => s.user_id === userId)) {
      try {
        const res = await sendWebPush({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
        await logPush(supabase, { userId, subscriptionId: sub.id, type: 'trial_reminder', payload, statusCode: res.status })
        if (res.ok) sent++
      } catch (err) {
        await logPush(supabase, { userId, subscriptionId: sub.id, type: 'trial_reminder', payload, error: err })
      }
    }
    await supabase.from('user_profiles').update({ trial_reminder_sent_at: new Date().toISOString() }).eq('id', userId)
  }
  return sent
}

// Minimal Web Push sender using Deno crypto APIs
async function sendWebPush(
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  vapidPublicKey: string,
  vapidPrivateKey: string
): Promise<Response> {
  // For proper Web Push encryption we need the web-push library
  // In Deno Edge Functions, we use the npm: specifier
  const webPush = await import('npm:web-push@3.6.7')

  webPush.setVapidDetails(
    'mailto:bonsai@example.com',
    vapidPublicKey,
    vapidPrivateKey
  )

  const result = await webPush.sendNotification(
    {
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    },
    payload
  )

  return new Response(null, { status: result.statusCode })
}
