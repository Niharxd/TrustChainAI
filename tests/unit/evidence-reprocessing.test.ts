import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  EvidenceClaimValidationError,
  persistReextractedEvidenceClaims,
  type EvidenceClaimReplacementRow,
} from '../../src/lib/evidence-reprocessing'

const requiredClaimTypes = [
  'supplier_legal_name',
  'registration_number',
  'tax_identification_number',
  'certificate_name',
  'certificate_number',
  'issue_date',
  'expiry_date',
  'declared_annual_revenue',
  'delivery_performance',
  'insurance_coverage',
  'compliance_statement',
] as const

const sourcePack = readFileSync('tests/fixtures/trustchain_synthetic_supplier_pages_2_to_4.txt', 'utf8')
const pages = sourcePack.split(/(?=PDF PAGE \d+ —)/).flatMap((section) => {
  const match = /^PDF PAGE (\d+) — [^\r\n]*\r?\n([\s\S]*)$/.exec(section)
  return match ? [{ page_number: Number(match[1]), text: match[2] }] : []
})

const legalNameQuote = 'Declared information: Anand Raj Technologies'
const taxIdQuote = 'Declared information: GSTIN: 21ABCDE1234F1Z5'
const certificateQuote = 'Value stated on certificate: ISO 9001:2015 — Quality Management Systems'
const certificateNumberQuote = 'Value stated on certificate: EX-ISO9K-2024-1188'
const issueDateQuote = 'Value stated on certificate: 15 November 2024'
const expiryDateQuote = 'Value stated on certificate: 14 November 2026'
const revenueQuote = 'Declared value: INR 4.8 crore'
const deliveryQuote = 'Declared value: 92% on-time delivery during FY 2025–26'
const secondAddressQuote = 'Declared value: Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India'

function foundClaim(claim_type: string, value: string, source_page: number, source_quote: string) {
  return { claim_type, value, source_page, source_quote, confidence: 0.94 }
}

function extractionResponse() {
  const claims = requiredClaimTypes.map((claim_type) => ({
    claim_type,
    value: null,
    source_page: null,
    source_quote: null,
    confidence: null,
  }))
  const values = new Map([
    ['supplier_legal_name', foundClaim('supplier_legal_name', 'Anand Raj Technologies', 2, legalNameQuote)],
    ['tax_identification_number', foundClaim('tax_identification_number', 'GSTIN: 21ABCDE1234F1Z5', 2, taxIdQuote)],
    ['certificate_name', foundClaim('certificate_name', 'ISO 9001:2015 — Quality Management Systems', 3, certificateQuote)],
    ['certificate_number', foundClaim('certificate_number', 'EX-ISO9K-2024-1188', 3, certificateNumberQuote)],
    ['issue_date', foundClaim('issue_date', '15 November 2024', 3, issueDateQuote)],
    ['expiry_date', foundClaim('expiry_date', '14 November 2026', 3, expiryDateQuote)],
    ['declared_annual_revenue', foundClaim('declared_annual_revenue', 'INR 4.8 crore', 4, revenueQuote)],
    ['delivery_performance', foundClaim('delivery_performance', '92% on-time delivery during FY 2025–26', 4, deliveryQuote)],
  ])
  return {
    claims: [
      ...claims.map((claim) => values.get(claim.claim_type) ?? claim),
      foundClaim('registered_address', 'Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India', 2,
        'Declared information: Plot 18, Tech Park Road, Bhubaneswar, Odisha 751024, India'),
      foundClaim('certificate_status', 'VALID', 3, 'Value stated on certificate: VALID'),
    ],
  }
}

const input = {
  organizationId: 'c0a80123-4567-489a-9abc-123456789abc',
  documentId: 'd0a80123-4567-489a-9abc-123456789abc',
  response: extractionResponse(),
  pages,
}

describe('transactional evidence re-extraction preparation', () => {
  it('persists source-backed delivery claims from the supplied synthetic PDF text', async () => {
    expect(pages).toHaveLength(3)
    expect(pages.find((page) => page.page_number === 4)?.text).toContain(deliveryQuote)
    expect(pages.find((page) => page.page_number === 2)?.text).toContain('Field: Supplier reference')
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)

    const count = await persistReextractedEvidenceClaims(input, replaceAtomically)
    const rows = replaceAtomically.mock.calls[0][0]
    const delivery = rows.find((row) => row.claim_key === 'delivery_performance')
    const taxId = rows.find((row) => row.claim_key === 'tax_identification_number')
    const registration = rows.find((row) => row.claim_key === 'registration_number')

    expect(count).toBe(requiredClaimTypes.length + 2)
    expect(delivery).toMatchObject({
      organization_id: input.organizationId,
      evidence_document_id: input.documentId,
      claim_value: { value: '92% on-time delivery during FY 2025–26', source_quote: deliveryQuote },
      page_number: 4,
      confidence: 0.94,
    })
    expect(taxId).toMatchObject({ page_number: 2, claim_value: { source_quote: taxIdQuote } })
    expect(registration).toMatchObject({ page_number: null, claim_value: { value: null, source_quote: null } })
    expect(rows.some((row) => row.claim_key === 'bank_verification')).toBe(false)
  })

  it('reproduces a duplicate at claims[12].claim_type and preserves prior extraction state', async () => {
    expect(pages.find((page) => page.page_number === 4)?.text).toContain(secondAddressQuote)
    const responseWithDuplicateAddress = {
      claims: [
        ...input.response.claims.slice(0, 12),
        foundClaim('registered_address', 'Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India', 4, secondAddressQuote),
        input.response.claims[12],
      ],
    }
    const existingClaims = [{ claim_key: 'delivery_performance', page_number: 4 }]
    const historicalAssessment = { id: 'assessment-1', evidence_snapshot: { claims: existingClaims } }
    const savedAssessment = structuredClone(historicalAssessment)
    const documentState = { extractionStatus: 'processing', extractionError: null as string | null }
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)
    const restorePriorState = vi.fn(async () => {
      documentState.extractionStatus = 'completed'
      documentState.extractionError = null
    })

    await expect(persistReextractedEvidenceClaims({
      ...input,
      response: responseWithDuplicateAddress,
    }, replaceAtomically, restorePriorState)).rejects.toMatchObject({
      diagnostics: expect.arrayContaining([{
        code: 'custom',
        path: 'claims[12].claim_type',
        expected: 'one entry for this claim_type',
        receivedType: 'string',
      }]),
    })

    expect(replaceAtomically).not.toHaveBeenCalled()
    expect(restorePriorState).toHaveBeenCalledOnce()
    expect(documentState).toEqual({ extractionStatus: 'completed', extractionError: null })
    expect(existingClaims).toEqual([{ claim_key: 'delivery_performance', page_number: 4 }])
    expect(historicalAssessment).toEqual(savedAssessment)
  })

  it('preserves additional same-type facts as source-backed other claims', async () => {
    const responseWithAdditionalAddress = {
      claims: [
        ...input.response.claims,
        foundClaim('other', 'Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India', 4, secondAddressQuote),
      ],
    }
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)

    await persistReextractedEvidenceClaims({
      ...input,
      response: responseWithAdditionalAddress,
    }, replaceAtomically)

    expect(replaceAtomically.mock.calls[0][0]).toContainEqual(expect.objectContaining({
      claim_key: 'other',
      claim_value: {
        value: 'Unit 402, Infocity Business Centre, Chandaka, Bhubaneswar, Odisha 751024, India',
        source_quote: secondAddressQuote,
      },
      page_number: 4,
    }))
  })

  it('reports the omitted delivery type safely and preserves the previous claims and completed state', async () => {
    const existingClaims = [{ claim_key: 'older claim' }]
    const historicalAssessment = { id: 'assessment-1', evidence_snapshot: { claims: existingClaims } }
    const savedAssessment = structuredClone(historicalAssessment)
    const documentState = { extractionStatus: 'processing', extractionError: null as string | null }
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)
    const restorePriorState = vi.fn(async () => {
      documentState.extractionStatus = 'completed'
      documentState.extractionError = null
    })
    const responseWithoutDelivery = {
      claims: input.response.claims.filter((claim) => claim.claim_type !== 'delivery_performance'),
    }

    let thrown: unknown
    try {
      await persistReextractedEvidenceClaims({
        ...input,
        response: responseWithoutDelivery,
      }, replaceAtomically, restorePriorState)
    } catch (reason) {
      thrown = reason
    }

    expect(thrown).toBeInstanceOf(EvidenceClaimValidationError)
    expect((thrown as EvidenceClaimValidationError).diagnostics).toContainEqual({
      code: 'custom',
      path: 'claims',
      expected: 'one required claim_type "delivery_performance" entry',
      receivedType: 'missing',
    })
    expect(replaceAtomically).not.toHaveBeenCalled()
    expect(restorePriorState).toHaveBeenCalledOnce()
    expect(documentState).toEqual({ extractionStatus: 'completed', extractionError: null })
    expect(existingClaims).toEqual([{ claim_key: 'older claim' }])
    expect(historicalAssessment).toEqual(savedAssessment)
  })

  it('reports malformed provenance by field without exposing source text', async () => {
    const responseWithoutQuote = {
      claims: input.response.claims.map((claim) => claim.claim_type === 'delivery_performance'
        ? { ...claim, source_quote: null }
        : claim),
    }
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)

    let thrown: unknown
    try {
      await persistReextractedEvidenceClaims({ ...input, response: responseWithoutQuote }, replaceAtomically)
    } catch (reason) {
      thrown = reason
    }

    expect(thrown).toBeInstanceOf(EvidenceClaimValidationError)
    const diagnostics = (thrown as EvidenceClaimValidationError).diagnostics
    expect(diagnostics).toContainEqual({
      code: 'custom',
      path: 'claims[8].source_quote',
      expected: 'non-empty source_quote for a found claim',
      receivedType: 'null',
    })
    expect(JSON.stringify(diagnostics)).not.toContain(deliveryQuote)
    expect(replaceAtomically).not.toHaveBeenCalled()
  })

  it('rejects unsupported bank-verification claims without exposing their contents', async () => {
    const bankQuote = 'Declared value: Not included in this sample pack'
    const responseWithBankClaim = {
      claims: [
        ...input.response.claims,
        foundClaim('bank_verification', 'Verified account', 4, bankQuote),
      ],
    }
    const replaceAtomically = vi.fn(async (rows: EvidenceClaimReplacementRow[]) => rows.length)

    let thrown: unknown
    try {
      await persistReextractedEvidenceClaims({ ...input, response: responseWithBankClaim }, replaceAtomically)
    } catch (reason) {
      thrown = reason
    }

    expect(thrown).toBeInstanceOf(EvidenceClaimValidationError)
    expect((thrown as EvidenceClaimValidationError).diagnostics).toContainEqual({
      code: 'invalid_value',
      path: 'claims[13].claim_type',
      expected: 'an allowed claim_type enum value',
      receivedType: 'string',
    })
    expect(JSON.stringify((thrown as EvidenceClaimValidationError).diagnostics)).not.toContain(bankQuote)
    expect(replaceAtomically).not.toHaveBeenCalled()
  })

  it('preserves existing claims and assessment snapshots when the atomic database replacement fails', async () => {
    const existingClaims = [{ claim_key: 'older claim' }]
    const historicalAssessment = { id: 'assessment-1', evidence_snapshot: { claims: existingClaims } }
    const savedAssessment = structuredClone(historicalAssessment)
    const documentState = { extractionStatus: 'processing', extractionError: null as string | null }
    const replaceAtomically = vi.fn(async () => {
      throw new Error('transaction rolled back')
    })
    const restorePriorState = vi.fn(async () => {
      documentState.extractionStatus = 'completed'
    })

    await expect(persistReextractedEvidenceClaims(input, replaceAtomically, restorePriorState))
      .rejects.toThrow('transaction rolled back')

    expect(restorePriorState).toHaveBeenCalledOnce()
    expect(documentState.extractionStatus).toBe('completed')
    expect(existingClaims).toEqual([{ claim_key: 'older claim' }])
    expect(historicalAssessment).toEqual(savedAssessment)
  })
})
