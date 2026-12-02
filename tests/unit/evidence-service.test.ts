import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  result: { error: null as { message: string } | null },
}))

vi.mock('../../src/lib/supabase', () => ({ supabase: { from: mocks.from } }))

import { saveExtractedPdfText } from '../../src/services/evidence'

const organizationId = 'c0a80123-4567-489a-9abc-123456789abc'
const documentId = 'd0a80123-4567-489a-9abc-123456789abc'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.result.error = null
  const builder = {
    update: mocks.update,
    eq: mocks.eq,
    then: (resolve: (value: typeof mocks.result) => unknown) => Promise.resolve(mocks.result).then(resolve),
  }
  mocks.from.mockReturnValue(builder)
  mocks.update.mockReturnValue(builder)
  mocks.eq.mockReturnValue(builder)
})

describe('evidence text persistence', () => {
  it('stores page-numbered text and scopes the update to the organization and document', async () => {
    await saveExtractedPdfText(organizationId, documentId, [
      { page_number: 1, text: 'Supplier name Northstar.' },
      { page_number: 2, text: 'Registration REG-204.' },
    ])

    expect(mocks.from).toHaveBeenCalledWith('evidence_documents')
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      extracted_content: [
        { page_number: 1, text: 'Supplier name Northstar.' },
        { page_number: 2, text: 'Registration REG-204.' },
      ],
      extraction_status: 'pending',
    }))
    expect(mocks.eq).toHaveBeenNthCalledWith(1, 'organization_id', organizationId)
    expect(mocks.eq).toHaveBeenNthCalledWith(2, 'id', documentId)
  })

  it('reports database persistence failures', async () => {
    mocks.result.error = { message: 'write denied' }

    await expect(saveExtractedPdfText(organizationId, documentId, [{ page_number: 1, text: 'Text' }]))
      .rejects.toThrow('Unable to save extracted PDF text: write denied')
  })
})
