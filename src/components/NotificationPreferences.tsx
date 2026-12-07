import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase-client'
import { useAuth } from '../contexts/AuthContext'
import { isPrefEnabled, PREF_LABELS, WEATHER_KEYS, type NotificationPrefs, type PrefKey } from '../lib/notification-prefs'

/**
 * Per-type push toggles, shown under the main notifications switch.
 * Everything is on by default (missing key = enabled).
 */
const NotificationPreferences: React.FC<{ isRtl: boolean }> = ({ isRtl }) => {
  const { user } = useAuth()
  const [prefs, setPrefs] = useState<NotificationPrefs>({})
  const [loaded, setLoaded] = useState(false)
  const [weatherOpen, setWeatherOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    supabase.from('user_profiles').select('notification_prefs').eq('id', user.id).single()
      .then(({ data }) => {
        setPrefs((data?.notification_prefs as NotificationPrefs) ?? {})
        setLoaded(true)
      })
  }, [user])

  const save = async (next: NotificationPrefs) => {
    if (!user) return
    const prev = prefs
    setPrefs(next) // optimistic
    setError(null)
    const { error: err } = await supabase.from('user_profiles').update({ notification_prefs: next }).eq('id', user.id)
    if (err) {
      setPrefs(prev)
      setError(isRtl ? 'השמירה נכשלה, נסה שוב' : 'Save failed, please try again')
    }
  }

  const toggle = (key: PrefKey) => save({ ...prefs, [key]: !isPrefEnabled(prefs, key) })

  // Weather group: on if at least one sub-type is on; toggling sets all sub-types
  const weatherOnCount = WEATHER_KEYS.filter(k => isPrefEnabled(prefs, k)).length
  const toggleWeatherAll = () => {
    const value = weatherOnCount === 0
    save({ ...prefs, ...Object.fromEntries(WEATHER_KEYS.map(k => [k, value])) })
  }

  if (!loaded) return null

  const label = (key: PrefKey) => `${PREF_LABELS[key].icon} ${isRtl ? PREF_LABELS[key].he : PREF_LABELS[key].en}`

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 space-y-1" dir={isRtl ? 'rtl' : 'ltr'}>
      <p className="text-xs text-gray-500 mb-2">{isRtl ? 'אילו התראות לקבל:' : 'Which notifications to receive:'}</p>

      <PrefRow label={label('treatment_due')} checked={isPrefEnabled(prefs, 'treatment_due')} onChange={() => toggle('treatment_due')} />

      {/* Weather group (collapsible) */}
      <div className="flex items-center justify-between py-1.5">
        <button type="button" onClick={() => setWeatherOpen(o => !o)} className="flex items-center gap-1.5 text-sm text-gray-700">
          <span>🌦️ {isRtl ? 'התראות מזג אוויר' : 'Weather alerts'}</span>
          <span className="text-[10px] text-gray-400">
            {weatherOnCount}/{WEATHER_KEYS.length} {weatherOpen ? '▲' : '▼'}
          </span>
        </button>
        <Switch checked={weatherOnCount > 0} onChange={toggleWeatherAll} />
      </div>
      {weatherOpen && (
        <div className={`${isRtl ? 'pr-5' : 'pl-5'} space-y-1`}>
          {WEATHER_KEYS.map(k => (
            <PrefRow key={k} small label={label(k)} checked={isPrefEnabled(prefs, k)} onChange={() => toggle(k)} />
          ))}
        </div>
      )}

      <PrefRow label={label('care_insight')} checked={isPrefEnabled(prefs, 'care_insight')} onChange={() => toggle('care_insight')} />
      <PrefRow label={label('friend_request')} checked={isPrefEnabled(prefs, 'friend_request')} onChange={() => toggle('friend_request')} />
      <PrefRow label={label('community_share')} checked={isPrefEnabled(prefs, 'community_share')} onChange={() => toggle('community_share')} />

      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </div>
  )
}

const PrefRow: React.FC<{ label: string; checked: boolean; onChange: () => void; small?: boolean }> = ({ label, checked, onChange, small }) => (
  <div className="flex items-center justify-between py-1.5">
    <span className={small ? 'text-xs text-gray-600' : 'text-sm text-gray-700'}>{label}</span>
    <Switch checked={checked} onChange={onChange} small={small} />
  </div>
)

const Switch: React.FC<{ checked: boolean; onChange: () => void; small?: boolean }> = ({ checked, onChange, small }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onChange}
    dir="ltr"
    className={`relative inline-flex items-center rounded-full transition-colors flex-shrink-0 ${small ? 'w-8 h-[18px]' : 'w-10 h-[22px]'} ${checked ? 'bg-[#52b788]' : 'bg-gray-200'}`}
  >
    <span
      className={`absolute bg-white rounded-full shadow transition-transform ${small ? 'w-3.5 h-3.5 top-[2px]' : 'w-4 h-4 top-[3px]'} ${
        checked ? (small ? 'translate-x-[16px]' : 'translate-x-[21px]') : 'translate-x-[2px]'
      }`}
    />
  </button>
)

export default NotificationPreferences
