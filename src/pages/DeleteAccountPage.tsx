import React from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import DeleteAccountRequest from '../components/DeleteAccountRequest'

// Public page used for both Google Play links:
//   Delete account URL: /delete-account
//   Delete data URL:    /delete-account#delete-data
// Google requires: app/developer name, prominent steps, what is deleted/kept and retention.
const DeleteAccountPage: React.FC = () => {
  const { i18n } = useTranslation()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const isRtl = i18n.language === 'he'
  const he = isRtl

  return (
    <div className="min-h-screen bg-[#f0f7f4] p-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl shadow p-6 space-y-5 text-sm text-gray-700" dir={isRtl ? 'rtl' : 'ltr'}>
        <div>
          <h1 className="text-lg font-bold text-[#2d6a4f]">
            {he ? 'מחיקת חשבון ומידע – YUTAKA Bonsai Manager' : 'Account and data deletion – YUTAKA Bonsai Manager'}
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            {he ? 'האפליקציה YUTAKA מופעלת על ידי FUNIS DESIGN (Shahar Funis).' : 'The YUTAKA app is operated by FUNIS DESIGN (Shahar Funis).'}
          </p>
        </div>

        {/* 1. Delete the whole account */}
        <section className="space-y-2">
          <h2 className="font-bold text-gray-800">{he ? '1. איך מבקשים למחוק את החשבון' : '1. How to request account deletion'}</h2>
          <ol className="list-decimal ps-5 space-y-1">
            <li>{he ? 'באפליקציה: הגדרות ← בתחתית העמוד ← "בקשת מחיקת חשבון" ← "שלח בקשת מחיקה".' : 'In the app: Settings → bottom of the page → "Request account deletion" → "Send deletion request".'}</li>
            <li>{he ? 'או בדף הזה: התחבר ולחץ "שלח בקשת מחיקה" למטה.' : 'Or on this page: sign in and press "Send deletion request" below.'}</li>
            <li>
              {he ? 'אין לך גישה לחשבון? שלח מייל מכתובת האימייל של החשבון אל ' : "Can't access your account? Email us from your account's email address at "}
              <a href="mailto:shaharfu@gmail.com?subject=Account%20deletion%20request" className="text-[#2d6a4f] underline">shaharfu@gmail.com</a>
              {he ? ' או שלח הודעת WhatsApp ל-050-7388838.' : ' or send a WhatsApp message to +972-50-7388838.'}
            </li>
          </ol>
          <p>{he ? 'נטפל בבקשה תוך 30 יום ונאשר את המחיקה באימייל.' : "We handle requests within 30 days and confirm the deletion by email."}</p>
        </section>

        {/* What is deleted / kept */}
        <section className="space-y-2">
          <h2 className="font-bold text-gray-800">{he ? 'מה נמחק ומה נשמר' : 'What is deleted and what is kept'}</h2>
          <p><b>{he ? 'נמחק לצמיתות:' : 'Permanently deleted:'}</b>{' '}
            {he
              ? 'פרטי החשבון (אימייל, שם, פרופיל), העצים, התמונות, תיעוד הטיפולים והתזכורות, מדידות האור, מיקום העצים, ההעדפות, מנויי ההתראות ולוג ההתראות, החברויות, וכל הפעילות בקהילה (פוסטים, תגובות ולייקים).'
              : 'account details (email, name, profile), trees, photos, care logs and reminders, light measurements, trees’ location, preferences, notification subscriptions and notification log, friendships, and all community activity (posts, comments and likes).'}
          </p>
          <p><b>{he ? 'נשמר:' : 'Kept:'}</b>{' '}
            {he
              ? 'לא נשמר מידע אישי. עותקי גיבוי של ספק האחסון עשויים להישמר לתקופה קצרה נוספת (עד 30 יום) ואז נמחקים. רשומות תשלום נשמרות אצל Google Play או Morning לפי המדיניות שלהם.'
              : 'No personal data is kept. Backup copies held by our hosting provider may remain for a short additional period (up to 30 days) and are then deleted. Payment records are kept by Google Play or Morning under their own policies.'}
          </p>
          <p className="text-xs text-gray-500">
            {he ? 'מנוי בתשלום ב-Google Play יש לבטל בנפרד: Google Play ← מנויים.' : 'A paid plan on Google Play must be cancelled separately: Google Play → Subscriptions.'}
          </p>
        </section>

        {/* Request form (signed-in users) */}
        <section className="border border-gray-200 rounded-xl p-4">
          {loading ? (
            <div className="flex justify-center py-4">
              <div className="w-6 h-6 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : user ? (
            <>
              <p className="text-xs text-gray-500 mb-3">{he ? 'מחובר בתור' : 'Signed in as'} <b>{user.email}</b></p>
              <DeleteAccountRequest isRtl={isRtl} variant="inline" />
            </>
          ) : (
            <div className="space-y-2">
              <p>{he ? 'כדי לשלוח בקשה מהדף הזה, התחבר ואז חזור לכאן.' : 'To send a request from this page, sign in and then come back here.'}</p>
              <button
                onClick={() => navigate('/login')}
                className="w-full bg-[#2d6a4f] hover:bg-[#245a42] text-white text-sm font-medium py-2 rounded-lg"
              >
                {he ? 'התחברות' : 'Sign in'}
              </button>
            </div>
          )}
        </section>

        {/* 2. Delete some data, keep the account */}
        <section id="delete-data" className="space-y-2 scroll-mt-4">
          <h2 className="font-bold text-gray-800">{he ? '2. מחיקת חלק מהמידע בלי למחוק את החשבון' : '2. Deleting some data without deleting your account'}</h2>
          <p>{he ? 'אפשר למחוק בעצמך, מתוך האפליקציה, בכל רגע:' : 'You can delete these yourself in the app at any time:'}</p>
          <ul className="list-disc ps-5 space-y-1">
            <li>{he ? 'עץ, כולל התמונות, הטיפולים והתזכורות שלו: בדף העץ ← מחיקה.' : 'A tree, including its photos, care logs and reminders: on the tree page → Delete.'}</li>
            <li>{he ? 'תמונה: בגלריית העץ ← מחיקת התמונה.' : 'A photo: in the tree’s gallery → delete the photo.'}</li>
            <li>{he ? 'טיפול מתוכנן: בלוח הבקרה ← מחיקה.' : 'A scheduled care task: on the dashboard → delete.'}</li>
            <li>{he ? 'התראות: הגדרות ← התראות ← לכבות סוגים או את כולן. כיבוי מלא מוחק את מנוי ההתראות.' : 'Notifications: Settings → Notifications → turn off types, or all of them. Turning them off fully deletes your notification subscription.'}</li>
          </ul>
          <p>
            {he ? 'לכל מחיקה אחרת של מידע מסוים, כתוב ל-' : 'For any other specific data you want deleted, email '}
            <a href="mailto:shaharfu@gmail.com?subject=Data%20deletion%20request" className="text-[#2d6a4f] underline">shaharfu@gmail.com</a>
            {he ? '. נטפל בבקשה תוך 30 יום.' : '. We handle requests within 30 days.'}
          </p>
          <p className="text-xs text-gray-500">
            {he ? 'לוג ההתראות נמחק אוטומטית אחרי חודשיים.' : 'The notification log is deleted automatically after two months.'}
          </p>
        </section>

        <button onClick={() => navigate('/privacy')} className="text-xs text-gray-400 hover:underline">
          {he ? 'מדיניות פרטיות' : 'Privacy policy'}
        </button>
      </div>
    </div>
  )
}

export default DeleteAccountPage
