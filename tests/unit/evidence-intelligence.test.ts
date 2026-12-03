import { describe, expect, it } from 'vitest'
import {
  classifySourceReliability,
  evaluateEvidenceIntelligence,
  type EvidenceClaim,
  type EvidenceDocument,
  type ProcurementCase,
  type Supplier,
} from '../../src/lib/evidence-intelligence'
import { getEvidenceRequirements } from '../../src/lib/evidence-requirements'

const organizationId = 'c0a80123-4567-489a-9abc-123456789abc'
const supplierId = 'd0a80123-4567-489a-9abc-123456789abc'
const evaluationDate = new Date('2025-01-01T12:00:00.000Z')

function supplier(overrides: Partial<Supplier> = {}): Supplier {
  return { id: supplierId, name: 'Northstar Components', ...overrides }
}

function document(id: string, overrides: Partial<EvidenceDocument> = {}): EvidenceDocument {
  return {
    id,
    organization_id: organizationId,
    supplier_id: supplierId,
    procurement_case_id: null,
    storage_path: `${organizationId}/${id}/evidence.pdf`,
    file_name: `${id}.pdf`,
    document_type: 'PDF',
    extraction_status: 'completed',
    expires_at: null,
    created_at: '2024-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function claim(
  id: string,
  documentId: string,
  claimKey: string,
  value: string | null,
  options: { page?: number | null; quote?: string | null; confidence?: number | null } = {},
): EvidenceClaim {
  return {
    id,
    organization_id: organizationId,
    evidence_document_id: documentId,
    claim_key: claimKey,
    claim_value: { value, source_quote: options.quote ?? (value ? `${claimKey}: ${value}` : null) },
    page_number: options.page === undefined ? 1 : options.page,
    confidence: options.confidence === undefined ? 0.92 : options.confidence,
    created_at: '2024-01-01T00:00:00.000Z',
  }
}

function evaluate(documents: EvidenceDocument[], claims: EvidenceClaim[], suppliers = [supplier()], cases: ProcurementCase[] = []) {
  return evaluateEvidenceIntelligence({ documents, claims, suppliers, cases }, { evaluatedAt: evaluationDate })
}

describe('deterministic evidence intelligence', () => {
  it('flags an expired certificate without altering the source claim', () => {
    const source = claim('claim-expiry', 'doc-cert', 'expiry_date', '2024-12-31', {
      page: 3,
      quote: 'Certificate expires on 2024-12-31.',
    })
    const originalValue = structuredClone(source.claim_value)
    const result = evaluate(
      [document('doc-cert', { file_name: 'quality-certificate.pdf' })],
      [claim('claim-name', 'doc-cert', 'certificate_name', 'ISO 9001'), source],
    )
    const finding = result.findings.find((item) => item.type === 'certificate_expired')

    expect(finding).toMatchObject({
      severity: 'high',
      relatedClaimIds: ['claim-expiry'],
      relatedDocumentIds: ['doc-cert'],
      sourcePages: [{ claimId: 'claim-expiry', documentId: 'doc-cert', pageNumber: 3 }],
      createdAt: evaluationDate.toISOString(),
    })
    expect(finding?.suggestedAction).toContain('reviewer')
    expect(source.claim_value).toEqual(originalValue)
  })

  it('flags a valid status that conflicts with a past expiry date and links both claims', () => {
    const result = evaluate(
      [document('doc-status', { file_name: 'ISO certificate.pdf' })],
      [
        claim('claim-cert-name', 'doc-status', 'certificate_name', 'ISO 9001'),
        claim('claim-status', 'doc-status', 'certificate_status', 'VALID', { page: 1 }),
        claim('claim-expiry', 'doc-status', 'expiry_date', '2024-11-30', { page: 2 }),
      ],
    )
    const finding = result.findings.find((item) => item.type === 'certificate_status_expiry_conflict')

    expect(finding?.relatedClaimIds).toEqual(['claim-expiry', 'claim-status'])
    expect(finding?.sourcePages.map((source) => source.pageNumber)).toEqual([1, 2])
  })

  it('flags conflicting expiry dates only when certificate identifiers match', () => {
    const sameCertificate = evaluate([document('cert-a'), document('cert-b')], [
      claim('name-a', 'cert-a', 'certificate_name', 'ISO 9001'),
      claim('number-a', 'cert-a', 'certificate_number', 'ISO-123'),
      claim('expiry-a', 'cert-a', 'expiry_date', '2025-03-01'),
      claim('name-b', 'cert-b', 'certificate_name', 'ISO 9001'),
      claim('number-b', 'cert-b', 'certificate_number', 'ISO-123'),
      claim('expiry-b', 'cert-b', 'expiry_date', '2025-04-01'),
    ])
    expect(sameCertificate.findings.some((item) => item.type === 'certificate_expiry_conflict')).toBe(true)

    const differentCertificates = evaluate([document('cert-a'), document('cert-b')], [
      claim('number-a', 'cert-a', 'certificate_number', 'ISO-123'),
      claim('expiry-a', 'cert-a', 'expiry_date', '2025-03-01'),
      claim('number-b', 'cert-b', 'certificate_number', 'ISO-456'),
      claim('expiry-b', 'cert-b', 'expiry_date', '2025-04-01'),
    ])
    expect(differentCertificates.findings.some((item) => item.type === 'certificate_expiry_conflict')).toBe(false)
  })

  it('ignores harmless address formatting but flags a meaningful registered-address change', () => {
    const documents = [document('address-a'), document('address-b')]
    const formattingOnly = evaluate(documents, [
      claim('address-1', 'address-a', 'registered_address', '10 High Street, Suite 4'),
      claim('address-2', 'address-b', 'registered_address', '10 HIGH ST., Ste. 4'),
    ])
    expect(formattingOnly.findings.some((item) => item.type === 'registered_address_conflict')).toBe(false)

    const changedAddress = evaluate(documents, [
      claim('address-1', 'address-a', 'registered_address', '10 High Street, Suite 4'),
      claim('address-2', 'address-b', 'registered_address', '20 High Street, Suite 4'),
    ])
    expect(changedAddress.findings.find((item) => item.type === 'registered_address_conflict')?.relatedClaimIds)
      .toEqual(['address-1', 'address-2'])
  })

  it('normalizes capitalization and whitespace before comparing supplier legal names', () => {
    const result = evaluate([document('name-a'), document('name-b')], [
      claim('name-1', 'name-a', 'supplier_legal_name', 'Northstar   Components Ltd.'),
      claim('name-2', 'name-b', 'supplier_legal_name', ' northstar components ltd '),
    ])

    expect(result.findings.some((item) => item.type === 'legal_name_conflict')).toBe(false)
  })

  it('does not compare revenue values from different reporting periods', () => {
    const result = evaluate([document('revenue-a'), document('revenue-b')], [
      claim('revenue-1', 'revenue-a', 'declared_annual_revenue', 'USD 1.2 million'),
      claim('year-1', 'revenue-a', 'financial_year', 'FY2023'),
      claim('revenue-2', 'revenue-b', 'declared_annual_revenue', 'USD 1.5 million'),
      claim('year-2', 'revenue-b', 'financial_year', 'FY2024'),
    ])

    expect(result.findings.some((item) => item.type === 'financial_value_conflict')).toBe(false)
    expect(result.findings.some((item) => item.type === 'comparison_context_unavailable')).toBe(false)
  })

  it('compares supported numeric values and units only within the same financial year', () => {
    const result = evaluate([document('revenue-a'), document('revenue-b')], [
      claim('revenue-1', 'revenue-a', 'declared_annual_revenue', 'USD 1.2 million'),
      claim('year-1', 'revenue-a', 'financial_year', 'FY2024'),
      claim('revenue-2', 'revenue-b', 'declared_annual_revenue', 'USD 1,300,000'),
      claim('year-2', 'revenue-b', 'financial_year', 'FY2024'),
    ])
    const finding = result.findings.find((item) => item.type === 'financial_value_conflict')

    expect(finding?.relatedClaimIds).toEqual(['revenue-1', 'revenue-2'])
    expect(result.findings.some((item) => item.type === 'financial_value_invalid')).toBe(false)
  })

  it('treats equivalent currency and unit formats as the same amount', () => {
    const result = evaluate([document('revenue-a'), document('revenue-b')], [
      claim('revenue-1', 'revenue-a', 'declared_annual_revenue', 'EUR 1,2 million'),
      claim('year-1', 'revenue-a', 'financial_year', 'FY2024'),
      claim('revenue-2', 'revenue-b', 'declared_annual_revenue', 'EUR 1.200.000,00'),
      claim('year-2', 'revenue-b', 'financial_year', 'FY2024'),
    ])

    expect(result.findings.some((item) => item.type === 'financial_value_conflict')).toBe(false)
    expect(result.findings.some((item) => item.type === 'financial_value_invalid')).toBe(false)
  })

  it('classifies mandatory evidence as missing when no supporting source exists', () => {
    const result = evaluate([], [], [supplier()])
    const registration = result.requirements.find((item) => item.id.endsWith('supplier-registration'))

    expect(registration?.status).toBe('MISSING')
    expect(result.findings.some((item) => item.type === 'missing_evidence')).toBe(true)
  })

  it('distinguishes an unprocessed possible bank document from missing tax evidence', () => {
    const result = evaluate([
      document('bank-upload', {
        file_name: 'bank-verification.pdf',
        extraction_status: 'pending',
      }),
    ], [])
    const bank = result.requirements.find((item) => item.id.endsWith('bank-verification'))
    const tax = result.requirements.find((item) => item.id.endsWith('tax-identification'))

    expect(bank?.status).toBe('UNVERIFIED')
    expect(bank?.relatedDocumentIds).toEqual(['bank-upload'])
    expect(tax?.status).toBe('MISSING')
  })

  it('distinguishes a registration identifier not found from an extracted but unverified identifier', () => {
    const result = evaluate([document('registration-doc')], [
      claim('registration-not-found', 'registration-doc', 'registration_number', null),
      claim('registration-found', 'registration-doc', 'registration_number', 'REG-204'),
    ])

    expect(result.findings.some((item) => item.type === 'registration_identifier_missing')).toBe(true)
    expect(result.findings.some((item) => item.type === 'registration_identifier_unverified')).toBe(true)
  })

  it('marks malformed registration identifiers for review without claiming a registry lookup', () => {
    const result = evaluate([document('registration-doc')], [
      claim('registration-invalid', 'registration-doc', 'registration_number', 'REG<#204>'),
    ])

    expect(result.findings.find((item) => item.type === 'registration_identifier_invalid_format')?.explanation)
      .toContain('not a registry lookup')
  })

  it('classifies declarations and supplier submissions without claiming independent verification', () => {
    expect(classifySourceReliability(document('self', { file_name: 'supplier-self-declaration.pdf' }), 'supplier_legal_name'))
      .toBe('SELF_DECLARED')
    expect(classifySourceReliability(document('cert', { file_name: 'certificate.pdf' }), 'certificate_name'))
      .toBe('SUPPLIER_SUBMITTED')
    expect(classifySourceReliability(null)).toBe('SYSTEM_DERIVED')
    expect(classifySourceReliability(document('synthetic', { file_name: 'synthetic-certificate.pdf' }), 'certificate_name'))
      .not.toBe('INDEPENDENTLY_VERIFIED')
  })

  it('keeps both original claims and their page references on one contradiction', () => {
    const result = evaluate([document('registration-a'), document('registration-b')], [
      claim('registration-1', 'registration-a', 'registration_number', 'REG-100', { page: 2 }),
      claim('registration-2', 'registration-b', 'registration_number', 'REG-200', { page: 4 }),
    ])
    const finding = result.findings.find((item) => item.type === 'registration_identifier_conflict')

    expect(finding?.relatedClaimIds).toEqual(['registration-1', 'registration-2'])
    expect(finding?.relatedDocumentIds).toEqual(['registration-a', 'registration-b'])
    expect(finding?.sourcePages).toEqual([
      { claimId: 'registration-1', documentId: 'registration-a', pageNumber: 2 },
      { claimId: 'registration-2', documentId: 'registration-b', pageNumber: 4 },
    ])
    expect(finding?.sourceEvidence.map((source) => source.value)).toEqual(['REG-100', 'REG-200'])
  })

  it('allows evidence requirements to be configured by procurement category', () => {
    const configured = getEvidenceRequirements('IT Hardware')
    expect(configured.map((item) => item.id)).toContain('bank-verification')
    expect(getEvidenceRequirements('custom category', {
      'custom-category': [{ id: 'custom', label: 'Custom proof', claimKeys: [], documentHints: [] }],
      default: [],
    })).toEqual([{ id: 'custom', label: 'Custom proof', claimKeys: [], documentHints: [] }])
  })

  it('detects different delivery percentages for the same reporting period', () => {
    const result = evaluate([document('delivery-a'), document('delivery-b')], [
      claim('delivery-1', 'delivery-a', 'delivery_performance', '92% on-time'),
      claim('period-1', 'delivery-a', 'reporting_period', '2024'),
      claim('delivery-2', 'delivery-b', 'delivery_performance', '84 percent'),
      claim('period-2', 'delivery-b', 'reporting_period', 'FY2024'),
    ])

    expect(result.findings.find((item) => item.type === 'delivery_performance_conflict')?.relatedClaimIds)
      .toEqual(['delivery-1', 'delivery-2'])
  })
})
