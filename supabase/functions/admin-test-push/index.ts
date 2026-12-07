// Edge Function: admin-test-push
// Sends a test push notification to one user and records it in push_logs.
// Caller must be an admin user (JWT) or use the service role key.
// Body: { user_id: string, title?: string, body?: string }

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { logPush } from '../_shared/push-log.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const token = (req.headers.get('authorization') || '').replace('Bearer ', '')
    if (!token) return json({ error: 'Unauthorized' }, 401)

    // This function is deployed with verify_jwt=true, so the gateway has already
    // checked the token signature; reading its role claim is safe.
    let authorized = token === SUPABASE_SERVICE_ROLE_KEY
    if (!authorized) {
      try {
        const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
        authorized = claims?.role === 'service_role'
      } catch { /* not a JWT */ }
    }
    if (!authorized) {
      const { data: { user } } = await supabase.auth.getUser(token)
      if (user) {
        const { data: profile } = await supabase.from('user_profiles').select('role').eq('id', user.id).single()
        authorized = profile?.role === 'admin'
      }
    }
    if (!authorized) return json({ error: 'Forbidden' }, 403)

    const { user_id, title, body } = await req.json()
    if (!user_id) return json({ error: 'Missing user_id' }, 400)

    const { data: subs } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', user_id)
    if (!subs || subs.length === 0) return json({ sent: 0, message: 'No push subscriptions' })

    const payload = JSON.stringify({
      title: title || '🧪 הודעת בדיקה',
      body: body || `בדיקת מערכת הפוש — ${new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}`,
      icon: '/pwa-192x192.png',
      url: '/dashboard',
    })

    const webPush = await import('npm:web-push@3.6.7')
    webPush.setVapidDetails('mailto:noreply@bonsai-manager.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)

    const results: Array<{ subscription_id: string; status: number | null; error?: string }> = []
    for (const sub of subs) {
      try {
        const res = await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)
        await logPush(supabase, { userId: user_id, subscriptionId: sub.id, type: 'test', payload, statusCode: res.statusCode })
        results.push({ subscription_id: sub.id, status: res.statusCode })
      } catch (e: any) {
        await logPush(supabase, { userId: user_id, subscriptionId: sub.id, type: 'test', payload, error: e })
        results.push({ subscription_id: sub.id, status: e?.statusCode ?? null, error: String(e?.body ?? e?.message ?? e) })
      }
    }

    return json({ sent: results.filter(r => r.status && r.status < 300).length, results })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
