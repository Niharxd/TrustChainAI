import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './use-auth'
import { useOrganization } from './use-organization'
import type { OrganizationMembership } from '../services/organizations'

type OrganizationGateProps = {
  onboarding: ReactNode
  children: (context: {
    organization: OrganizationMembership
    notice: string | null
    dismissNotice: () => void
  }) => ReactNode
}

export function OrganizationGate({ onboarding, children }: OrganizationGateProps) {
  const { currentOrganization, loading, error, notice, refreshOrganizations, dismissNotice } = useOrganization()
  const { signOut } = useAuth()
  const location = useLocation()

  if (loading) return <div className="auth-loading"><span className="spinner" />Loading your organization…</div>
  if (error) {
    return (
      <div className="auth-loading organization-load-error">
        <section className="organization-error-card">
          <span className="auth-eyebrow">WORKSPACE ACCESS</span>
          <h1>We couldn’t load your organization</h1>
          <p role="alert">{error}</p>
          <div className="organization-error-actions">
            <button className="button button-primary" type="button" onClick={() => {
              void refreshOrganizations().catch((reason: unknown) => console.error('Unable to reload organizations.', reason))
            }}>Try again</button>
            <button className="button button-secondary" type="button" onClick={() => {
              void signOut().catch((reason: unknown) => console.error('Unable to sign out.', reason))
            }}>Sign out</button>
          </div>
        </section>
      </div>
    )
  }

  if (!currentOrganization) {
    if (location.pathname !== '/onboarding') return <Navigate to="/onboarding" replace state={{ from: location }} />
    return onboarding
  }

  if (location.pathname === '/onboarding') return <Navigate to="/dashboard" replace />
  return children({ organization: currentOrganization, notice, dismissNotice })
}
