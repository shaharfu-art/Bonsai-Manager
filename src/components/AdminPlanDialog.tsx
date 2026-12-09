import React, { useState } from 'react'
import type { AdminUser } from '../hooks/useAdminData'

type Duration = '1m' | '3m' | '1y' | 'forever' | 'custom'

const addMonths = (months: number) => { const d = new Date(); d.setMonth(d.getMonth() + months); return d }
const toDateInput = (d: Date) => d.toISOString().split('T')[0]
// End of the chosen day, so "until 31/12" includes the whole day
const endOfDayIso = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T23:59:59`).toISOString()

/**
 * Admin: give a user a plan without payment for a chosen period, revoke it,
 * or set the free-trial end date.
 */
const AdminPlanDialog: React.FC<{
  user: AdminUser
  isRtl: boolean
  onClose: () => void
  grantPlan: (userId: string, plan: 'free' | 'premium' | 'pro', expiresAt: string | null) => Promise<string | null>
  setTrialEnd: (userId: string, trialEndsAt: string) => Promise<string | null>
}> = ({ user, isRtl, onClose, grantPlan, setTrialEnd }) => {
  const he = isRtl
  const [plan, setPlan] = useState<'premium' | 'pro'>(user.plan === 'pro' ? 'pro' : 'premium')
  const [duration, setDuration] = useState<Duration>('1m')
  const [customDate, setCustomDate] = useState(toDateInput(addMonths(1)))
  const [trialDate, setTrialDate] = useState(toDateInput(user.trial_ends_at ? new Date(user.trial_ends_at) : addMonths(1)))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const [now] = useState(() => Date.now())
  const paidActive = (user.plan === 'premium' || user.plan === 'pro') && (!user.plan_expires_at || new Date(user.plan_expires_at).getTime() > now)
  const trialActive = !!user.trial_ends_at && new Date(user.trial_ends_at).getTime() > now
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : (he ? 'ללא הגבלה' : 'no end date'))

  const run = async (fn: () => Promise<string | null>, okText: string) => {
    setBusy(true); setMessage(null)
    const err = await fn()
    setBusy(false)
    setMessage(err ? `❌ ${err}` : `✅ ${okText}`)
  }

  const expiresAt = (): string | null => {
    switch (duration) {
      case '1m': return addMonths(1).toISOString()
      case '3m': return addMonths(3).toISOString()
      case '1y': return addMonths(12).toISOString()
      case 'forever': return null
      case 'custom': return endOfDayIso(customDate)
    }
  }

  const durations: Array<[Duration, string]> = [
    ['1m', he ? 'חודש' : '1 month'],
    ['3m', he ? '3 חודשים' : '3 months'],
    ['1y', he ? 'שנה' : '1 year'],
    ['forever', he ? 'ללא הגבלה' : 'No end date'],
    ['custom', he ? 'עד תאריך' : 'Until date'],
  ]

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4" dir={he ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-gray-800">🎁 {he ? 'מנוי ותקופת ניסיון' : 'Plan & trial'}</h3>
            <p className="text-xs text-gray-500">{user.display_name || user.full_name || user.email}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>

        {/* Current status */}
        <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600 space-y-1">
          <div>
            {he ? 'מנוי: ' : 'Plan: '}<b>{paidActive ? user.plan : 'free'}</b>
            {paidActive && <> · {he ? 'עד ' : 'until '}{fmt(user.plan_expires_at)}</>}
            {user.payment_provider && <> · {user.payment_provider === 'admin_grant' ? (he ? 'הוענק ע"י אדמין' : 'granted by admin') : user.payment_provider}</>}
          </div>
          <div>{he ? 'ניסיון: ' : 'Trial: '}{trialActive ? <><b>{he ? 'פעיל' : 'active'}</b> · {he ? 'עד ' : 'until '}{fmt(user.trial_ends_at)}</> : (he ? 'הסתיים' : 'ended')}</div>
        </div>

        {/* Grant a plan */}
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-700">{he ? 'הענקת מנוי ללא תשלום' : 'Grant a plan (no payment)'}</p>
          <div className="flex gap-2">
            {(['premium', 'pro'] as const).map(p => (
              <button key={p} onClick={() => setPlan(p)}
                className={`flex-1 text-sm py-1.5 rounded-lg border ${plan === p ? 'bg-[#2d6a4f] text-white border-[#2d6a4f]' : 'border-gray-300 text-gray-700'}`}>
                {p === 'premium' ? 'Premium (15)' : 'Pro (∞)'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {durations.map(([d, label]) => (
              <button key={d} onClick={() => setDuration(d)}
                className={`text-xs px-2.5 py-1 rounded-full border ${duration === d ? 'bg-amber-100 border-amber-300 text-amber-800' : 'border-gray-300 text-gray-600'}`}>
                {label}
              </button>
            ))}
          </div>
          {duration === 'custom' && (
            <input type="date" value={customDate} min={toDateInput(new Date())} onChange={e => setCustomDate(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm" />
          )}
          <div className="flex gap-2">
            <button disabled={busy}
              onClick={() => run(() => grantPlan(user.id, plan, expiresAt()), he ? 'המנוי הוענק' : 'Plan granted')}
              className="flex-1 bg-[#2d6a4f] hover:bg-[#245a42] text-white text-sm py-2 rounded-lg disabled:opacity-50">
              {he ? 'הענק' : 'Grant'}
            </button>
            {paidActive && (
              <button disabled={busy}
                onClick={() => run(() => grantPlan(user.id, 'free', null), he ? 'המנוי בוטל' : 'Plan revoked')}
                className="text-sm px-3 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                {he ? 'בטל מנוי' : 'Revoke'}
              </button>
            )}
          </div>
          {user.payment_provider === 'google_play' && paidActive && (
            <p className="text-[11px] text-amber-700">
              {he ? '⚠️ למשתמש מנוי בתשלום ב-Google Play. שינוי כאן לא מבטל את החיוב שם.' : '⚠️ This user has a paid Google Play subscription. Changing it here does not cancel billing there.'}
            </p>
          )}
        </div>

        {/* Trial end date */}
        <div className="space-y-2 border-t border-gray-100 pt-3">
          <p className="text-sm font-medium text-gray-700">{he ? 'סיום תקופת הניסיון' : 'Trial end date'}</p>
          <div className="flex gap-2 items-center">
            <input type="date" value={trialDate} onChange={e => setTrialDate(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm" />
            <button disabled={busy}
              onClick={() => run(() => setTrialEnd(user.id, endOfDayIso(trialDate)), he ? 'תאריך הניסיון עודכן' : 'Trial date updated')}
              className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              {he ? 'עדכן' : 'Update'}
            </button>
          </div>
        </div>

        {message && <p className="text-xs text-gray-700">{message}</p>}
      </div>
    </div>
  )
}

export default AdminPlanDialog
