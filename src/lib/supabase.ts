import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseEnvironment } from './environment'
import type { Database } from '../types/database'

export const supabase: SupabaseClient<Database> | null = supabaseEnvironment.configured
  ? createClient<Database>(supabaseEnvironment.url!, supabaseEnvironment.anonKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null
