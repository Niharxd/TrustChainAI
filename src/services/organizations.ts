import type { Database } from '../types/database'

export type OrganizationMembership = {
  id: string
  name: string
  slug: string
  role: Database['public']['Tables']['organization_members']['Row']['role']
}

export type OrganizationCreationResult = {
  status: 'created' | 'existing'
  organizations: OrganizationMembership[]
}

export async function getCurrentUserOrganizations(): Promise<OrganizationMembership[]> {
  const supabase = await getSupabaseClient()
  const { data: { user }, error: userError } = await supabase.auth.getUser()

  if (userError) throw new Error(`Unable to verify your session: ${userError.message}`)
  if (!user) throw new Error('Your session could not be verified. Please sign in again.')

  const { data: memberships, error: membershipError } = await supabase
    .from('organization_members')
    .select('organization_id, role, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })

  if (membershipError) throw new Error(`Unable to load organization memberships: ${membershipError.message}`)
  if (!memberships?.length) return []

  const { data: organizations, error: organizationsError } = await supabase
    .from('organizations')
    .select('id, name, slug')
    .in('id', memberships.map(({ organization_id }) => organization_id))

  if (organizationsError) throw new Error(`Unable to load organization details: ${organizationsError.message}`)

  const organizationById = new Map(organizations.map((organization) => [organization.id, organization]))
  return memberships.map((membership) => {
    const organization = organizationById.get(membership.organization_id)
    if (!organization) {
      throw new Error('An organization membership was found, but its organization details are unavailable.')
    }
    return { ...organization, role: membership.role }
  })
}

export async function createOrganizationForCurrentUser(
  name: string,
  slug: string,
): Promise<OrganizationCreationResult> {
  const existingOrganizations = await getCurrentUserOrganizations()
  if (existingOrganizations.length) {
    return { status: 'existing', organizations: existingOrganizations }
  }

  const supabase = await getSupabaseClient()
  const { data: organizationId, error } = await supabase.rpc('create_organization_with_owner', {
    p_name: name,
    p_slug: slug,
  })

  if (error) {
    const organizationsAfterError = await getCurrentUserOrganizations()
    if (organizationsAfterError.length) {
      return { status: 'existing', organizations: organizationsAfterError }
    }
    throw new Error(getOrganizationCreationError(error))
  }

  const organizations = await getCurrentUserOrganizations()
  if (!organizations.length) {
    throw new Error('The organization was created, but its owner membership could not be loaded. Please retry.')
  }

  return {
    status: organizationId && organizations.some(({ id }) => id === organizationId) ? 'created' : 'existing',
    organizations,
  }
}

function getOrganizationCreationError(error: { code: string; message: string }): string {
  if (error.code === '23505') return 'That organization slug is already in use. Choose a different slug.'
  if (error.code === '42501') return 'Your session is no longer authorized. Please sign in again.'
  return error.message || 'Unable to create the organization. Please try again.'
}

async function getSupabaseClient() {
  const { supabase } = await import('../lib/supabase')
  if (!supabase) throw new Error('Supabase is not connected. Add the required environment variables first.')
  return supabase
}
