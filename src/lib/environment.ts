import { z } from 'zod'

const environmentSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional().or(z.literal('')),
  VITE_SUPABASE_ANON_KEY: z.string().min(1).optional().or(z.literal('')),
})

export function parseSupabaseEnvironment(values: Record<string, string | undefined>) {
  const parsed = environmentSchema.safeParse(values)
  if (!parsed.success) {
    throw new Error(`Invalid Supabase environment: ${parsed.error.message}`)
  }

  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey } = parsed.data
  if (Boolean(url) !== Boolean(anonKey)) {
    throw new Error('Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to connect Supabase.')
  }

  return { url, anonKey, configured: Boolean(url && anonKey) }
}

export const supabaseEnvironment = parseSupabaseEnvironment({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
})

export const isSupabaseConfigured = supabaseEnvironment.configured
