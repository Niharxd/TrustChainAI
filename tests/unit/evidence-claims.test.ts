import { describe, expect, it } from 'vitest'
import { extractedClaimSchema, geminiExtractionSchema, quoteAppearsOnPage } from '../../src/lib/evidence-claims'

describe('structured evidence extraction response validation', () => {
  const requiredNullClaims = [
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
  ].map((claim_type) => ({
    claim_type,
    value: null,
    source_page: null,
    source_quote: null,
    confidence: null,
  }))

  it('accepts a source-backed claim with confidence and page provenance', () => {
    expect(geminiExtractionSchema.safeParse({
      claims: requiredNullClaims.map((claim) => claim.claim_type === 'registration_number'
        ? { ...claim, value: 'REG-204', source_page: 2, source_quote: 'Registration number: REG-204', confidence: 0.94 }
        : claim),
    }).success).toBe(true)
  })

  it('requires an explicitly sourced 92% on-time delivery claim on page 4', () => {
    const sourceQuote = 'Delivery performance: 92% on-time.'
    const result = geminiExtractionSchema.safeParse({
      claims: requiredNullClaims.map((claim) => claim.claim_type === 'delivery_performance'
        ? {
          ...claim,
          value: '92% on-time',
          source_page: 4,
          source_quote: sourceQuote,
          confidence: 0.94,
        }
        : claim),
    })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.claims.find((claim) => claim.claim_type === 'delivery_performance')).toMatchObject({
      value: '92% on-time',
      source_page: 4,
      source_quote: sourceQuote,
    })
    expect(quoteAppearsOnPage(sourceQuote, 'Page 4: Delivery performance: 92% on-time.')).toBe(true)
    expect(geminiExtractionSchema.safeParse({
      claims: requiredNullClaims.filter((claim) => claim.claim_type !== 'delivery_performance'),
    }).success).toBe(false)
  })

  it('allows not-found values only when source evidence and confidence are null', () => {
    expect(geminiExtractionSchema.safeParse({
      claims: requiredNullClaims,
    }).success).toBe(true)
    expect(geminiExtractionSchema.safeParse({
      claims: requiredNullClaims.map((claim) => claim.claim_type === 'tax_identification_number'
        ? { ...claim, source_page: 1, source_quote: 'ID', confidence: 0.2 }
        : claim),
    }).success).toBe(false)
  })

  it('rejects malformed, out-of-range, and extra-property model responses', () => {
    expect(geminiExtractionSchema.safeParse({ claims: [...requiredNullClaims, { claim_type: 'unknown', value: 'x', source_page: 0, source_quote: null, confidence: 1.4 }] }).success).toBe(false)
    expect(geminiExtractionSchema.safeParse({ claims: requiredNullClaims, invented: true }).success).toBe(false)
    expect(geminiExtractionSchema.safeParse({ claims: requiredNullClaims.slice(1) }).success).toBe(false)
    expect(geminiExtractionSchema.safeParse({ claims: [...requiredNullClaims, { claim_type: 'other', value: null, source_page: null, source_quote: null, confidence: null }] }).success).toBe(false)
  })

  it('checks that a supporting quotation is present on the cited page', () => {
    expect(quoteAppearsOnPage('Registration number: REG-204', 'Registration   number: REG-204')).toBe(true)
    expect(quoteAppearsOnPage('REG-205', 'Registration number: REG-204')).toBe(false)
  })

  it('accepts optional evidence-intelligence claim types without requiring them in every document', () => {
    expect(extractedClaimSchema.safeParse({
      claim_type: 'registered_address',
      value: '10 High Street',
      source_page: 2,
      source_quote: 'Registered address: 10 High Street',
      confidence: 0.9,
    }).success).toBe(true)
    expect(geminiExtractionSchema.safeParse({ claims: requiredNullClaims }).success).toBe(true)
  })
})
