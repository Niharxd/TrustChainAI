import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  result: { data: [] as unknown[], error: null as { message: string } | null },
}))

vi.mock('../../src/lib/supabase', () => ({ supabase: { from: mocks.from } }))

import { listEvidenceClaimsForOrganization } from '../../src/services/evidence'

const organizationId = 'c0a80123-4567-489a-9abc-123456789abc'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.result.data = []
  mocks.result.error = null
  const builder = {
    select: mocks.select,
    eq: mocks.eq,
    order: mocks.order,
    then: (resolve: (value: typeof mocks.result) => unknown) => Promise.resolve(mocks.result).then(resolve),
  }
  mocks.from.mockReturnValue(builder)
  mocks.select.mockReturnValue(builder)
  mocks.eq.mockReturnValue(builder)
  mocks.order.mockReturnValue(builder)
})

describe('organization-scoped evidence intelligence reads', () => {
  it('filters claims by the current organization before evaluation', async () => {
    await listEvidenceClaimsForOrganization(organizationId)

    expect(mocks.from).toHaveBeenCalledWith('evidence_claims')
    expect(mocks.select).toHaveBeenCalledWith('*')
    expect(mocks.eq).toHaveBeenCalledWith('organization_id', organizationId)
  })

  it('surfaces row-level access failures rather than returning an empty result', async () => {
    mocks.result.error = { message: 'row-level security denied the read' }

    await expect(listEvidenceClaimsForOrganization(organizationId))
      .rejects.toThrow('Unable to load extracted claims: row-level security denied the read')
  })
})
