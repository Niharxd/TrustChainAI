import { describe, expect, it } from 'vitest'
import { parseSupabaseEnvironment } from '../../src/lib/environment'

describe('Supabase environment validation', () => {
  it('allows both credentials to be absent for local UI development', () => {
    expect(parseSupabaseEnvironment({})).toEqual({
      url: undefined,
      anonKey: undefined,
      configured: false,
    })
  })

  it('rejects partial or malformed credentials', () => {
    expect(() => parseSupabaseEnvironment({ VITE_SUPABASE_URL: 'https://project.supabase.co' }))
      .toThrow('Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY')
    expect(() => parseSupabaseEnvironment({ VITE_SUPABASE_URL: 'not-a-url', VITE_SUPABASE_ANON_KEY: 'public-key' }))
      .toThrow('Invalid Supabase environment')
  })
})
