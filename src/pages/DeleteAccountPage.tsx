import React from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import DeleteAccountRequest from '../components/DeleteAccountRequest'

// Public page for the Google Play "account deletion" URL: /delete-account
const DeleteAccountPage: React.FC = () => {
  const { i18n } = useTranslation()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const isRtl = i18n.language === 'he'

  return (
    <div className="min-h-screen bg-[#f0f7f4] p-4">
      <div className="max-w-md mx-auto bg-white rounded-2xl shadow p-6 space-y-4" dir={isRtl ? 'rtl' : 'ltr'}>
        <h1 className="text-lg font-bold text-[#2d6a4f]">
          {isRtl ? 'מחיקת חשבון – YUTAKA' : 'Delete your account – YUTAKA'}
        </h1>

        {loading ? (
          <div className="flex justify-center py-6">
            <div className="w-6 h-6 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : user ? (
          <>
            <p className="text-xs text-gray-500">{isRtl ? 'מחובר בתור' : 'Signed in as'} <b>{user.email}</b></p>
            <DeleteAccountRequest isRtl={isRtl} variant="inline" />
          </>
        ) : (
          <div className="space-y-3 text-sm text-gray-700">
            <p>
              {isRtl
                ? 'כדי לבקש מחיקה של החשבון וכל המידע שלו, התחבר ואז חזור לדף הזה.'
                : 'To request deletion of your account and all its data, sign in and then come back to this page.'}
            </p>
            <button
              onClick={() => navigate('/login')}
              className="w-full bg-[#2d6a4f] hover:bg-[#245a42] text-white text-sm font-medium py-2 rounded-lg"
            >
              {isRtl ? 'התחברות' : 'Sign in'}
            </button>
            <p className="text-xs text-gray-500">
              {isRtl ? 'אין לך גישה לחשבון? שלח בקשה מכתובת האימייל של החשבון אל ' : "Can't access your account? Send a request from your account's email address to "}
              <a href="mailto:shaharfu@gmail.com?subject=Account%20deletion%20request" className="text-[#2d6a4f] underline">shaharfu@gmail.com</a>.
              {isRtl ? ' נטפל בבקשה תוך 30 יום.' : " We'll handle it within 30 days."}
            </p>
          </div>
        )}

        <button onClick={() => navigate('/privacy')} className="text-xs text-gray-400 hover:underline">
          {isRtl ? 'מדיניות פרטיות' : 'Privacy policy'}
        </button>
      </div>
    </div>
  )
}

export default DeleteAccountPage
