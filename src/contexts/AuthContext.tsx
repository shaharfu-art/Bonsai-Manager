import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase-client'
import i18n from '../i18n'

// Track last seen + the language the user actually sees (used by server-side push texts)
const trackVisit = (userId: string) => {
  const language = i18n.language === 'en' ? 'en' : 'he'
  // Device time zone, used for push quiet hours and local send time
  let timezone: string | undefined
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined } catch { /* keep server value */ }
  supabase.from('user_profiles').update({ last_seen_at: new Date().toISOString(), language, ...(timezone ? { timezone } : {}) }).eq('id', userId).then(() => {})
}

interface AuthContextType {
  user: User | null
  session: Session | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  resetPassword: (email: string) => Promise<void>
  signInWithGoogle: () => Promise<void>
}


const AuthContext = createContext<AuthContextType | null>(null)


export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  
const [session, setSession] = useState<Session | null>(null)
  
const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      setLoading(false)
      // Track last seen
      if (session?.user) trackVisit(session.user.id)
    })

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session)
        setUser(session?.user ?? null)
        setLoading(false)
        // Track last seen on sign in
        if (_event === 'SIGNED_IN' && session?.user) trackVisit(session.user.id)
      }
    )

    
return () => subscription.unsubscribe()
  }, [])

  
const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw new Error(error.message || 'Login failed')
  }

  
const signUp = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) throw new Error(error.message || 'Signup failed')
    // If email confirmation is required, session will be null
    if (data.user && !data.session) {
      throw new Error('CONFIRM_EMAIL')
    }
  }

  
const signOut = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) throw new Error(error.message || 'Sign out failed')
  }

  
const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email)
    if (error) throw new Error(error.message || 'Password reset failed')
  }

  
const signInWithGoogle = async () => {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    })
    if (error) throw error
    // Force redirect in all cases (including PWA standalone)
    if (data?.url) {
      window.location.href = data.url
    }
  }

  
return (
    <AuthContext.Provider
      value={{ user, session, loading, signIn, signUp, signOut, resetPassword, signInWithGoogle }}
    >
      {children}
    </AuthContext.Provider>
  )
}


export function useAuth(): AuthContextType {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  
return context
}


export default AuthContext
