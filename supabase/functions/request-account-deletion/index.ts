// Edge Function: request-account-deletion
// Records an account deletion request for the calling user and notifies the admins by push.
// Nothing is deleted here — the admin handles requests manually.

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
    const { data: { user } } = await supabase.auth.getUser(token)
    if (!user) return json({ error: 'Unauthorized' }, 401)

    // Already has an open request → idempotent success
    const { data: existing } = await supabase
      .from('deletion_requests').select('id, created_at').eq('user_id', user.id).eq('status', 'pending').maybeSingle()
    if (existing) return json({ ok: true, already: true, created_at: existing.created_at })

    const { data: created, error: insertErr } = await supabase
      .from('deletion_requests').insert({ user_id: user.id, email: user.email ?? null }).select('created_at').single()
    if (insertErr) return json({ error: insertErr.message }, 500)

    // Notify admins (best effort — the request is already saved)
    try {
      const { data: admins } = await supabase.from('user_profiles').select('id').eq('role', 'admin')
      const adminIds = (admins ?? []).map(a => a.id)
      if (adminIds.length > 0) {
        const { data: subs } = await supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', adminIds)
        if (subs && subs.length > 0) {
          const payload = JSON.stringify({
            title: '🗑️ בקשת מחיקת חשבון',
            body: `${user.email ?? user.id} ביקש למחוק את החשבון`,
            icon: '/pwa-192x192.png',
            url: '/admin',
          })
          const webPush = await import('npm:web-push@3.6.7')
          webPush.setVapidDetails('mailto:noreply@bonsai-manager.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
          for (const sub of subs) {
            try {
              const res = await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)
              await logPush(supabase, { userId: sub.user_id, subscriptionId: sub.id, type: 'admin_alert', payload, statusCode: res.statusCode })
            } catch (e) {
              await logPush(supabase, { userId: sub.user_id, subscriptionId: sub.id, type: 'admin_alert', payload, error: e })
            }
          }
        }
      }
    } catch (e) {
      console.warn('Admin notify failed:', e)
    }

    return json({ ok: true, already: false, created_at: created.created_at })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
