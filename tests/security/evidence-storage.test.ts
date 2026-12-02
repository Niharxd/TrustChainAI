import { describe, expect, it } from 'vitest'
import { createEvidenceStoragePath, MAX_EVIDENCE_FILE_SIZE, validateEvidenceFile } from '../../src/lib/evidence-storage'

const organizationId = 'c0a80123-4567-489a-9abc-123456789abc'
const documentId = 'd0a80123-4567-489a-9abc-123456789abc'

describe('evidence storage input assumptions', () => {
  it('builds organization-prefixed paths and sanitizes filenames', () => {
    expect(createEvidenceStoragePath(organizationId, documentId, '../signed contract.pdf'))
      .toBe(`${organizationId}/${documentId}/signed_contract.pdf`)
  })

  it('rejects malformed tenant and document identifiers', () => {
    expect(() => createEvidenceStoragePath('not-an-id', documentId, 'evidence.pdf'))
      .toThrow('A valid organization ID is required')
    expect(() => createEvidenceStoragePath(organizationId, 'not-an-id', 'evidence.pdf'))
      .toThrow('A valid document ID is required')
  })

  it('enforces the supported type and file-size user experience rules', () => {
    expect(validateEvidenceFile({ name: 'evidence.pdf', size: 12, type: 'application/pdf' })).toBeNull()
    expect(validateEvidenceFile({ name: 'evidence.txt', size: 12, type: 'application/pdf' })).toContain('PDF')
    expect(validateEvidenceFile({ name: 'evidence.pdf', size: 12, type: 'text/plain' })).toContain('PDF')
    expect(validateEvidenceFile({ name: 'script.exe', size: 12, type: 'application/octet-stream' }))
      .toContain('Choose a PDF')
    expect(validateEvidenceFile({ name: 'large.pdf', size: MAX_EVIDENCE_FILE_SIZE + 1, type: 'application/pdf' }))
      .toContain('20 MB or smaller')
  })
})
