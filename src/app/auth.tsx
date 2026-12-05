import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured } from '../lib/environment'
import { AuthContext, type AuthContextValue } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let active = true
    let unsubscribe = () => {}
    void import('../lib/supabase').then(async ({ supabase }) => {
      if (!active || !supabase) return
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        setSession(nextSession)
        setLoading(false)
      })
      unsubscribe = () => subscription.unsubscribe()
      const { data, error } = await supabase.auth.getSession()
      if (!active) return
      if (error) console.error('Unable to restore the Supabase session.', error)
      setSession(data.session)
      setLoading(false)
    }).catch((error: unknown) => {
      if (!active) return
      console.error('Unable to load the Supabase client.', error)
      setLoading(false)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    session,
    loading,
    connected: isSupabaseConfigured,
    signIn: async (email, password) => {
      const supabase = await getSupabaseClient()
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
    },
    signUp: async (email, password, fullName) => {
      const supabase = await getSupabaseClient()
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      })
      if (error) throw error
    },
    signOut: async () => {
      const supabase = await getSupabaseClient()
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    },
    resetPassword: async (email) => {
      const supabase = await getSupabaseClient()
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (error) throw error
    },
    updatePassword: async (password) => {
      const supabase = await getSupabaseClient()
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
    },
  }), [loading, session])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

async function getSupabaseClient() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not connected. Add the required environment variables first.')
  }
  const { supabase } = await import('../lib/supabase')
  if (!supabase) throw new Error('Supabase is not connected.')
  return supabase
}
