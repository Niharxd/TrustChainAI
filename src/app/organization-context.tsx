import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './use-auth'
import { OrganizationContext, type OrganizationContextValue } from './organization-store'
import {
  createOrganizationForCurrentUser,
  getCurrentUserOrganizations,
  type OrganizationMembership,
} from '../services/organizations'

export function OrganizationProvider({ children }: { children: ReactNode }) {
  const { loading: authLoading, session } = useAuth()
  const userId = session?.user.id
  const [organizations, setOrganizations] = useState<OrganizationMembership[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const requestId = useRef(0)

  const loadOrganizations = useCallback(async () => {
    if (!userId) throw new Error('Sign in before loading organization memberships.')
    const activeRequest = ++requestId.current

    try {
      const currentOrganizations = await getCurrentUserOrganizations()
      if (activeRequest === requestId.current) {
        setOrganizations(currentOrganizations)
        setError(null)
      }
      return currentOrganizations
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Unable to load your organization memberships.'
      if (activeRequest === requestId.current) setError(message)
      throw reason
    } finally {
      if (activeRequest === requestId.current) setLoading(false)
    }
  }, [userId])

  const refreshOrganizations = useCallback(async () => {
    if (authLoading) return []
    setLoading(true)
    setError(null)
    return loadOrganizations()
  }, [authLoading, loadOrganizations])

  useEffect(() => {
    if (authLoading || !userId) return
    void loadOrganizations().catch((reason: unknown) => {
      console.error('Unable to load organization memberships.', reason)
    })
    return () => {
      requestId.current += 1
    }
  }, [authLoading, userId, loadOrganizations])

  const createOrganization = useCallback(async (name: string, slug: string) => {
    const result = await createOrganizationForCurrentUser(name, slug)
    setOrganizations(result.organizations)
    setError(null)
    setNotice(result.status === 'created'
      ? 'Your organization is ready. You are its owner.'
      : 'Your existing organization membership is ready.')
  }, [])

  const value = useMemo<OrganizationContextValue>(() => ({
    organizations,
    currentOrganization: organizations[0] ?? null,
    loading,
    error,
    notice,
    refreshOrganizations,
    createOrganization,
    dismissNotice: () => setNotice(null),
  }), [organizations, loading, error, notice, refreshOrganizations, createOrganization])

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>
}
