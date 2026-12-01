import { beforeEach, describe, expect, it, vi } from 'vitest'

const supabaseMocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    auth: { getUser: supabaseMocks.getUser },
    from: supabaseMocks.from,
    rpc: supabaseMocks.rpc,
  },
}))

import {
  createOrganizationForCurrentUser,
  getCurrentUserOrganizations,
} from '../../src/services/organizations'

const membership = {
  organization_id: 'org-1',
  role: 'owner',
  created_at: '2026-01-01T00:00:00Z',
}
const organization = { id: 'org-1', name: 'Northstar Group', slug: 'northstar-group' }

function membershipQuery(result: { data: typeof membership[]; error: null | { message: string } }) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue(result),
  }
  supabaseMocks.from.mockReturnValueOnce(query)
  return query
}

function organizationQuery(result: { data: typeof organization[]; error: null | { message: string } }) {
  const query = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue(result),
  }
  supabaseMocks.from.mockReturnValueOnce(query)
  return query
}

describe('organization access and provisioning', () => {
  beforeEach(() => {
    supabaseMocks.getUser.mockResolvedValue({ data: { user: { id: 'authenticated-user' } }, error: null })
    supabaseMocks.from.mockReset()
    supabaseMocks.rpc.mockReset()
  })

  it('loads the signed-in user memberships and joins visible organizations', async () => {
    const memberships = membershipQuery({ data: [membership], error: null })
    const organizations = organizationQuery({ data: [organization], error: null })

    await expect(getCurrentUserOrganizations()).resolves.toEqual([{ ...organization, role: 'owner' }])
    expect(memberships.eq).toHaveBeenCalledWith('user_id', 'authenticated-user')
    expect(organizations.in).toHaveBeenCalledWith('id', ['org-1'])
  })

  it('does not call the creation RPC when a membership already exists', async () => {
    membershipQuery({ data: [membership], error: null })
    organizationQuery({ data: [organization], error: null })

    await expect(createOrganizationForCurrentUser('Another org', 'another-org')).resolves.toEqual({
      status: 'existing',
      organizations: [{ ...organization, role: 'owner' }],
    })
    expect(supabaseMocks.rpc).not.toHaveBeenCalled()
  })

  it('calls the owner-provisioning RPC and verifies the resulting membership', async () => {
    membershipQuery({ data: [], error: null })
    supabaseMocks.rpc.mockResolvedValue({ data: 'org-1', error: null })
    membershipQuery({ data: [membership], error: null })
    organizationQuery({ data: [organization], error: null })

    await expect(createOrganizationForCurrentUser('Northstar Group', 'northstar-group')).resolves.toEqual({
      status: 'created',
      organizations: [{ ...organization, role: 'owner' }],
    })
    expect(supabaseMocks.rpc).toHaveBeenCalledWith('create_organization_with_owner', {
      p_name: 'Northstar Group',
      p_slug: 'northstar-group',
    })
  })

  it('surfaces RPC errors when no concurrent membership was created', async () => {
    membershipQuery({ data: [], error: null })
    supabaseMocks.rpc.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate slug' },
    })
    membershipQuery({ data: [], error: null })

    await expect(createOrganizationForCurrentUser('Northstar Group', 'northstar-group'))
      .rejects.toThrow('That organization slug is already in use.')
  })
})
