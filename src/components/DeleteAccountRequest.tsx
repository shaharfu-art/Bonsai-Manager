import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase-client'
import { useAuth } from '../contexts/AuthContext'

/**
 * Account deletion REQUEST (handled manually by the admin within 30 days).
 * `variant="link"`: small grey link that opens a confirmation dialog (Settings footer).
 * `variant="inline"`: the confirmation content shown directly (the /delete-account page).
 */
const DeleteAccountRequest: React.FC<{ isRtl: boolean; variant?: 'link' | 'inline' }> = ({ isRtl, variant = 'link' }) => {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [pendingSince, setPendingSince] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Show "already requested" if there is an open request
  useEffect(() => {
    if (!user) return
    supabase.from('deletion_requests').select('created_at').eq('user_id', user.id).eq('status', 'pending').maybeSingle()
      .then(({ data }) => { if (data) setPendingSince(data.created_at) })
  }, [user])

  const submit = async () => {
    setSending(true)
    setError(null)
    const { data, error: fnErr } = await supabase.functions.invoke('request-account-deletion', { body: {} })
    setSending(false)
    if (fnErr || !data?.ok) {
      setError(isRtl ? 'שליחת הבקשה נכשלה. נסה שוב, או כתוב ל-shaharfu@gmail.com' : 'Sending the request failed. Try again, or email shaharfu@gmail.com')
      return
    }
    setPendingSince(data.created_at ?? new Date().toISOString())
  }

  const body = (
    <div className="space-y-3 text-sm text-gray-700" dir={isRtl ? 'rtl' : 'ltr'}>
      {pendingSince ? (
        <p>
          ✅ {isRtl
            ? `הבקשה שלך התקבלה (${new Date(pendingSince).toLocaleDateString('he-IL')}). נטפל בה תוך 30 יום וניצור איתך קשר באימייל.`
            : `Your request was received (${new Date(pendingSince).toLocaleDateString('en-US')}). We'll handle it within 30 days and contact you by email.`}
        </p>
      ) : (
        <>
          <p>
            {isRtl
              ? 'שליחת הבקשה תביא למחיקת החשבון וכל המידע שלו: עצים, תמונות, טיפולים, תזכורות ופעילות בקהילה. המחיקה סופית.'
              : 'This request will lead to deleting your account and all its data: trees, photos, care logs, reminders and community activity. Deletion is permanent.'}
          </p>
          <p className="text-xs text-gray-500">
            {isRtl
              ? 'נטפל בבקשה תוך 30 יום. אם יש לך מנוי בתשלום, בטל אותו בנפרד ב-Google Play ← מנויים.'
              : "We'll handle the request within 30 days. If you have a paid plan, cancel it separately in Google Play → Subscriptions."}
          </p>
          <p className="text-xs text-gray-500">
            {isRtl
              ? 'רוצה רק פחות התראות? אפשר לבחור אותן בהגדרות ← התראות.'
              : 'Just want fewer notifications? You can choose them in Settings → Notifications.'}
          </p>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2 pt-1">
            <button
              onClick={submit}
              disabled={sending}
              className="flex-1 bg-red-600 hover:bg-red-700 text-white text-sm font-medium py-2 rounded-lg disabled:opacity-50"
            >
              {sending ? '…' : isRtl ? 'שלח בקשת מחיקה' : 'Send deletion request'}
            </button>
            {variant === 'link' && (
              <button onClick={() => setOpen(false)} className="flex-1 border border-gray-300 text-gray-700 text-sm py-2 rounded-lg hover:bg-gray-50">
                {isRtl ? 'ביטול' : 'Cancel'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )

  if (variant === 'inline') return body

  return (
    <>
      <div className="text-center pt-2 pb-4">
        <button onClick={() => setOpen(true)} className="text-[11px] text-gray-400 hover:text-gray-500 hover:underline">
          {isRtl ? 'בקשת מחיקת חשבון' : 'Request account deletion'}
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold text-gray-800 mb-3" dir={isRtl ? 'rtl' : 'ltr'}>
              {isRtl ? 'בקשת מחיקת חשבון' : 'Request account deletion'}
            </h3>
            {body}
            {pendingSince && (
              <button onClick={() => setOpen(false)} className="w-full mt-4 border border-gray-300 text-gray-700 text-sm py-2 rounded-lg hover:bg-gray-50">
                {isRtl ? 'סגור' : 'Close'}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}

export default DeleteAccountRequest
