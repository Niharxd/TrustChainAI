import { createContext } from 'react'
import type { OrganizationMembership } from '../services/organizations'

export type OrganizationContextValue = {
  organizations: OrganizationMembership[]
  currentOrganization: OrganizationMembership | null
  loading: boolean
  error: string | null
  notice: string | null
  refreshOrganizations: () => Promise<OrganizationMembership[]>
  createOrganization: (name: string, slug: string) => Promise<void>
  dismissNotice: () => void
}

export const OrganizationContext = createContext<OrganizationContextValue | null>(null)
