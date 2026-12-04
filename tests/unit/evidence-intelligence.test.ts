import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classifySourceReliability,
  evaluateEvidenceIntelligence,
  type EvidenceClaim,
  type EvidenceDocument,
  type ProcurementCase,
  type Supplier,
} from '../../src/lib/evidence-intelligence'
import { createDefaultItHardwarePolicy } from '../../src/lib/decision-policy'
import { getEvidenceRequirements } from '../../src/lib/evidence-requirements'
import { calculateRiskAssessment } from '../../src/lib/risk-engine'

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
    extracted_content: null,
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
    claim_value: { value, source_quote: options.quote === undefined ? (value ? `${claimKey}: ${value}` : null) : options.quote },
    page_number: options.page === undefined ? 1 : options.page,
    confidence: options.confidence === undefined ? 0.92 : options.confidence,
    created_at: '2024-01-01T00:00:00.000Z',
  }
}

function evaluate(documents: EvidenceDocument[], claims: EvidenceClaim[], suppliers = [supplier()], cases: ProcurementCase[] = []) {
  return evaluateEvidenceIntelligence({ documents, claims, suppliers, cases }, { evaluatedAt: evaluationDate })
}

function compareRevenueValues(firstValue: string, secondValue: string) {
  return evaluate([document('revenue-a'), document('revenue-b')], [
    claim('revenue-1', 'revenue-a', 'declared_annual_revenue', firstValue),
    claim('year-1', 'revenue-a', 'financial_year', 'FY 2025–26'),
    claim('revenue-2', 'revenue-b', 'declared_annual_revenue', secondValue),
    claim('year-2', 'revenue-b', 'financial_year', 'FY 2025–26'),
  ])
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

  it('detects an additional address preserved as other and cites both pages', () => {
    const firstQuote = 'Registered address Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India'
    const secondQuote = 'Registered address Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India'
    const storedPages = [
      { page_number: 2, text: `Supplier details ${firstQuote} Tax identifier GSTIN` },
      { page_number: 4, text: `Supplier details ${secondQuote} Annual turnover declaration` },
    ]

    const result = evaluate([document('address-pack', {
      file_name: 'synthetic_supplier_evidence_pack.pdf',
      extracted_content: storedPages,
    })], [
      claim('address-first', 'address-pack', 'registered_address', 'Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India', {
        page: 2,
        quote: firstQuote,
      }),
      claim('address-second', 'address-pack', 'other', 'Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India', {
        page: 4,
        quote: secondQuote,
      }),
    ])
    const finding = result.findings.find((item) => item.type === 'registered_address_conflict')

    expect(finding).toMatchObject({
      relatedClaimIds: ['address-first', 'address-second'],
      sourcePages: [
        { claimId: 'address-first', documentId: 'address-pack', pageNumber: 2 },
        { claimId: 'address-second', documentId: 'address-pack', pageNumber: 4 },
      ],
      description: 'Registered address differs between pages 2 and 4 of synthetic_supplier_evidence_pack.pdf.',
    })
    expect(finding?.sourceEvidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ claimId: 'address-first', claimKey: 'registered_address', sourceQuote: firstQuote, pageNumber: 2 }),
      expect.objectContaining({ claimId: 'address-second', claimKey: 'registered_address', sourceQuote: secondQuote, pageNumber: 4 }),
    ]))
  })

  it('does not reclassify an other claim when its source quote omits the address label', () => {
    const address = 'Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India'
    const result = evaluate([document('address-pack', {
      extracted_content: [{ page_number: 4, text: `Registered address ${address}` }],
    })], [
      claim('unlabeled-other', 'address-pack', 'other', address, {
        page: 4,
        quote: address,
      }),
    ])

    expect(result.findings.some((item) => item.type === 'registered_address_conflict')).toBe(false)
    expect(result.sources.find((item) => item.claimId === 'unlabeled-other')?.claimKey).toBe('other')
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

  it('parses the synthetic INR crore value and preserves its extracted value, quote and period', () => {
    const sourcePack = readFileSync('tests/fixtures/trustchain_synthetic_supplier_pages_2_to_4.txt', 'utf8').replace(/\r\n/g, '\n')
    const revenueQuote = 'Declared value: INR 4.8 crore'
    const periodQuote = 'Field: Annual turnover (FY 2025–26)\nDeclared value: INR 4.8 crore'
    expect(sourcePack).toContain(revenueQuote)
    expect(sourcePack).toContain(periodQuote)
    const result = evaluate([document('synthetic-turnover', { file_name: 'synthetic_supplier_evidence_pack.pdf' })], [
      claim('turnover-48-crore', 'synthetic-turnover', 'declared_annual_revenue', 'INR 4.8 crore', {
        page: 4,
        quote: revenueQuote,
      }),
      claim('turnover-period', 'synthetic-turnover', 'financial_year', 'FY 2025–26', {
        page: 4,
        quote: periodQuote,
      }),
    ])
    const source = result.sources.find((item) => item.claimId === 'turnover-48-crore')
    const period = result.sources.find((item) => item.claimId === 'turnover-period')

    expect(result.findings.some((item) => item.type === 'financial_value_invalid')).toBe(false)
    expect(source).toMatchObject({ value: 'INR 4.8 crore', sourceQuote: revenueQuote, pageNumber: 4 })
    expect(period).toMatchObject({ value: 'FY 2025–26', sourceQuote: periodQuote, pageNumber: 4 })
  })

  it('compares lakh, crore and ordinary numeric values after deterministic normalization', () => {
    const crore = compareRevenueValues('INR 4.8 crore', 'INR 48,000,000')
    expect(crore.findings.some((item) => item.type === 'financial_value_invalid')).toBe(false)
    expect(crore.findings.some((item) => item.type === 'financial_value_conflict')).toBe(false)

    const lakh = compareRevenueValues('₹ 25 lakh', 'INR 25,00,000')
    expect(lakh.findings.some((item) => item.type === 'financial_value_invalid')).toBe(false)
    expect(lakh.findings.some((item) => item.type === 'financial_value_conflict')).toBe(false)
  })

  it('keeps currency differences uncertain rather than comparing unlike currencies', () => {
    const result = compareRevenueValues('INR 4.8 crore', 'USD 48,000,000')
    const uncertainty = result.findings.find((item) => item.type === 'comparison_context_unavailable')

    expect(uncertainty?.relatedClaimIds).toEqual(['revenue-1', 'revenue-2'])
    expect(result.findings.some((item) => item.type === 'financial_value_conflict')).toBe(false)
    expect(result.sources.find((item) => item.claimId === 'revenue-1')?.value).toBe('INR 4.8 crore')
    expect(result.sources.find((item) => item.claimId === 'revenue-2')?.value).toBe('USD 48,000,000')
  })

  it('keeps malformed financial values invalid', () => {
    const result = evaluate([document('bad-revenue')], [
      claim('bad-revenue-claim', 'bad-revenue', 'declared_annual_revenue', 'INR four crore'),
    ])

    expect(result.findings.find((item) => item.type === 'financial_value_invalid')?.relatedClaimIds)
      .toEqual(['bad-revenue-claim'])
  })

  it('classifies mandatory evidence as missing when no supporting source exists', () => {
    const result = evaluate([], [], [supplier()])
    const registration = result.requirements.find((item) => item.id.endsWith('supplier-registration'))

    expect(registration?.status).toBe('MISSING')
    expect(result.findings.some((item) => item.type === 'missing_evidence')).toBe(true)
  })

  it('counts source-backed 92% on-time delivery on page 4 as present mandatory evidence', () => {
    const sourceQuote = 'Delivery performance: 92% on-time.'
    const result = evaluate(
      [document('delivery-pack', { file_name: 'synthetic_supplier_evidence_pack.pdf' })],
      [claim('delivery-92', 'delivery-pack', 'delivery_performance', '92% on-time', {
        page: 4,
        quote: sourceQuote,
      })],
      [supplier()],
      [{
        id: 'case-delivery',
        supplier_id: supplierId,
        title: 'Annual IT Infrastructure Procurement 2026',
        category: 'IT Hardware',
      }],
    )
    const requirement = result.requirements.find((item) => item.id.endsWith('delivery-performance'))
    const source = result.sources.find((item) => item.claimId === 'delivery-92')
    const assessment = calculateRiskAssessment({
      findings: result.findings,
      requirements: result.requirements,
      sources: result.sources,
      documentNames: new Map([['delivery-pack', 'synthetic_supplier_evidence_pack.pdf']]),
      policy: {
        ...createDefaultItHardwarePolicy('2024-01-01T00:00:00.000Z'),
        mandatoryEvidence: ['delivery-performance'],
        version: 1,
        enabled: true,
      },
    }, { calculatedAt: evaluationDate })

    expect(requirement).toMatchObject({
      status: 'PRESENT',
      relatedClaimIds: ['delivery-92'],
      relatedDocumentIds: ['delivery-pack'],
    })
    expect(source).toMatchObject({
      pageNumber: 4,
      sourceQuote,
      value: '92% on-time',
    })
    expect(assessment.hardStops).not.toContain('Missing mandatory evidence')
    expect(assessment.factors).toHaveLength(0)
  })

  it('keeps bank verification missing and does not infer registration from the supplied synthetic PDF', () => {
    const sourcePack = readFileSync('tests/fixtures/trustchain_synthetic_supplier_pages_2_to_4.txt', 'utf8')
    const deliveryQuote = 'Declared value: 92% on-time delivery during FY 2025–26'
    const taxIdQuote = 'Declared information: GSTIN: 21ABCDE1234F1Z5'
    expect(sourcePack).toContain(deliveryQuote)
    expect(sourcePack).toContain('Declared value: Not included in this sample pack')

    const result = evaluate(
      [document('synthetic-pack', { file_name: 'synthetic_supplier_evidence_pack.pdf' })],
      [
        claim('delivery-92', 'synthetic-pack', 'delivery_performance', '92% on-time delivery during FY 2025–26', {
          page: 4,
          quote: deliveryQuote,
        }),
        claim('supplier-tax-id', 'synthetic-pack', 'tax_identification_number', 'GSTIN: 21ABCDE1234F1Z5', {
          page: 2,
          quote: taxIdQuote,
        }),
        claim('supplier-address', 'synthetic-pack', 'registered_address', 'Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India', {
          page: 2,
          quote: 'Declared information: Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India',
        }),
      ],
      [supplier()],
      [{
        id: 'case-synthetic-pack',
        supplier_id: supplierId,
        title: 'Annual IT Infrastructure Procurement 2026',
        category: 'IT Hardware',
      }],
    )

    expect(result.requirements.find((item) => item.id.endsWith('delivery-performance'))?.status).toBe('PRESENT')
    expect(result.requirements.find((item) => item.id.endsWith('bank-verification'))?.status).toBe('MISSING')
    expect(result.requirements.find((item) => item.id.endsWith('supplier-registration'))?.status).toBe('MISSING')
    expect(result.requirements.find((item) => item.id.endsWith('tax-identification'))?.status).toBe('PRESENT')
  })

  it('does not mark a claim present when page or source quote provenance is missing', () => {
    const result = evaluate(
      [document('delivery-unverified')],
      [claim('delivery-without-source', 'delivery-unverified', 'delivery_performance', '92% on-time', {
        page: null,
        quote: null,
      })],
      [supplier()],
      [{
        id: 'case-delivery',
        supplier_id: supplierId,
        title: 'Annual IT Infrastructure Procurement 2026',
        category: 'IT Hardware',
      }],
    )

    expect(result.requirements.find((item) => item.id.endsWith('delivery-performance'))?.status)
      .toBe('UNVERIFIED')
  })

  it('does not confuse supplier address or tax ID with registration proof', () => {
    const result = evaluate([document('supplier-profile')], [
      claim('supplier-address', 'supplier-profile', 'registered_address', '10 High Street'),
      claim('supplier-tax-id', 'supplier-profile', 'tax_identification_number', 'TIN-204'),
    ])

    expect(result.requirements.find((item) => item.id.endsWith('supplier-registration'))?.status)
      .toBe('MISSING')
    expect(result.requirements.find((item) => item.id.endsWith('tax-identification'))?.status)
      .toBe('PRESENT')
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
