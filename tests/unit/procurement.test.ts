import { beforeEach, describe, expect, it, vi } from 'vitest'
import { procurementCaseInputSchema, supplierInputSchema } from '../../src/lib/procurement-validation'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  single: vi.fn(),
}))

vi.mock('../../src/lib/supabase', () => ({ supabase: { from: mocks.from } }))

import { saveProcurementCase, saveSupplier } from '../../src/services/procurement'

const organizationId = 'c0a80123-4567-489a-9abc-123456789abc'
const supplierId = 'd0a80123-4567-489a-9abc-123456789abc'
const caseId = 'e0a80123-4567-489a-9abc-123456789abc'
const supplierInput = {
  name: '  Northstar Services ',
  registration_number: 'REG-1',
  tax_identification_number: null,
  country_code: 'gb',
  contact_name: null,
  contact_email: '',
  contact_phone: null,
  status: 'pending_review' as const,
}
const caseInput = {
  supplier_id: supplierId,
  title: 'Annual services renewal',
  description: 'Renewal of the current service agreement.',
  category: 'Services',
  estimated_contract_value: 125000,
  currency: 'USD',
  status: 'draft' as const,
}

beforeEach(() => {
  vi.clearAllMocks()
  const builder = {
    insert: mocks.insert,
    update: mocks.update,
    select: mocks.select,
    eq: mocks.eq,
    order: mocks.order,
    single: mocks.single,
  }
  mocks.from.mockReturnValue(builder)
  mocks.insert.mockReturnValue(builder)
  mocks.update.mockReturnValue(builder)
  mocks.select.mockReturnValue(builder)
  mocks.eq.mockReturnValue(builder)
  mocks.order.mockReturnValue(builder)
  mocks.single.mockResolvedValue({ data: { id: supplierId }, error: null })
})

describe('supplier and procurement validation', () => {
  it('normalizes valid supplier fields and rejects invalid contact and status values', () => {
    expect(supplierInputSchema.parse(supplierInput)).toMatchObject({
      name: 'Northstar Services',
      country_code: 'GB',
      contact_email: null,
      status: 'pending_review',
    })
    expect(supplierInputSchema.safeParse({ ...supplierInput, contact_email: 'not-an-email' }).success).toBe(false)
    expect(supplierInputSchema.safeParse({ ...supplierInput, status: 'reviewed' }).success).toBe(false)
  })

  it('requires a valid supplier, title, currency, and non-negative contract value for a case', () => {
    expect(procurementCaseInputSchema.safeParse(caseInput).success).toBe(true)
    expect(procurementCaseInputSchema.safeParse({ ...caseInput, description: '' }).success).toBe(false)
    expect(procurementCaseInputSchema.safeParse({ ...caseInput, supplier_id: 'not-a-uuid' }).success).toBe(false)
    expect(procurementCaseInputSchema.safeParse({ ...caseInput, estimated_contract_value: -1 }).success).toBe(false)
    expect(procurementCaseInputSchema.safeParse({ ...caseInput, currency: 'US' }).success).toBe(false)
  })
})

describe('organization-scoped procurement persistence', () => {
  it('creates suppliers using the current organization ID', async () => {
    await saveSupplier(organizationId, supplierInputSchema.parse(supplierInput))
    expect(mocks.from).toHaveBeenCalledWith('suppliers')
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      organization_id: organizationId,
      name: 'Northstar Services',
      country_code: 'GB',
    }))
  })

  it('creates a case linked to the selected supplier and organization', async () => {
    await saveProcurementCase(organizationId, caseInput)
    expect(mocks.from).toHaveBeenCalledWith('procurement_cases')
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      organization_id: organizationId,
      supplier_id: supplierId,
      title: 'Annual services renewal',
    }))
  })

  it('scopes edits to both the organization and record ID', async () => {
    await saveProcurementCase(organizationId, caseInput, caseId)
    expect(mocks.eq).toHaveBeenNthCalledWith(1, 'organization_id', organizationId)
    expect(mocks.eq).toHaveBeenNthCalledWith(2, 'id', caseId)
  })

  it('surfaces database persistence failures', async () => {
    mocks.single.mockResolvedValue({ data: null, error: { message: 'row-level security denied the write' } })
    await expect(saveSupplier(organizationId, supplierInputSchema.parse(supplierInput)))
      .rejects.toThrow('Unable to create supplier: row-level security denied the write')
  })
})
