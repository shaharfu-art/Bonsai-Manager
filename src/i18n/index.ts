import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import he from './locales/he.json'
import en from './locales/en.json'

// Default language is English for everyone; Hebrew only when chosen in Settings.
// One-time migration (Dec 2026): users who were already signed in and saw Hebrew
// because their device is in Hebrew keep Hebrew, as if they had chosen it.
const DEFAULT_LANG_MIGRATION_KEY = 'lang-default-en-v1'

function detectLanguage(): string {
  const saved = localStorage.getItem('language')
  if (saved) return saved

  if (!localStorage.getItem(DEFAULT_LANG_MIGRATION_KEY)) {
    localStorage.setItem(DEFAULT_LANG_MIGRATION_KEY, '1')
    // Supabase keeps the session under "sb-<project-ref>-auth-token"
    const hasExistingSession = Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token'))
    const deviceIsHebrew = (navigator.language?.split('-')[0] ?? '') === 'he'
    if (hasExistingSession && deviceIsHebrew) {
      localStorage.setItem('language', 'he')
      return 'he'
    }
  }

  return 'en'
}

i18n.use(initReactI18next).init({
  resources: {
    he: { translation: he },
    en: { translation: en },
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
})

export default i18n
