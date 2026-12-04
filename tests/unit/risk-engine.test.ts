import { describe, expect, it } from 'vitest'
import type { EvidenceFinding, EvidenceRequirementResult } from '../../src/lib/evidence-intelligence'
import { createDefaultItHardwarePolicy } from '../../src/lib/decision-policy'
import { calculateRiskAssessment } from '../../src/lib/risk-engine'

const calculatedAt = new Date('2026-12-04T06:00:00.000Z')
const documentId = 'c0a80123-4567-489a-9abc-123456789abc'
const claimId = 'd0a80123-4567-489a-9abc-123456789abc'
const policy = {
  ...createDefaultItHardwarePolicy('2026-01-01T00:00:00.000Z'),
  version: 1,
  enabled: true,
}

function finding(id: string, type: string): EvidenceFinding {
  return {
    id,
    type,
    severity: 'high',
    status: 'OPEN',
    description: `Finding ${id}`,
    relatedClaimIds: [claimId],
    relatedDocumentIds: [documentId],
    sourcePages: [{ claimId, documentId, pageNumber: 4 }],
    sourceEvidence: [{
      claimId,
      documentId,
      supplierId: 'supplier-1',
      claimKey: 'registration_number',
      value: 'REG-1',
      sourceQuote: 'Registration number: REG-1',
      pageNumber: 4,
      extractionConfidence: 0.95,
      reliability: 'SUPPLIER_SUBMITTED',
    }],
    explanation: 'Conflicting source-backed claims were detected.',
    suggestedAction: 'Ask a reviewer to verify the source documents.',
    createdAt: calculatedAt.toISOString(),
    supplierId: 'supplier-1',
    supplierName: 'Northstar',
    procurementCaseId: 'case-1',
  }
}

function requirement(id: string, status: EvidenceRequirementResult['status']): EvidenceRequirementResult {
  return {
    id: `supplier-1:case-1:${id}`,
    label: id,
    category: 'IT Hardware',
    status,
    supplierId: 'supplier-1',
    supplierName: 'Northstar',
    procurementCaseId: 'case-1',
    procurementCaseTitle: 'Hardware renewal',
    relatedClaimIds: [],
    relatedDocumentIds: [],
  }
}

function calculate(
  findings: EvidenceFinding[] = [],
  requirements = [
    requirement('supplier-registration', 'PRESENT'),
    requirement('tax-identification', 'PRESENT'),
    requirement('quality-certification', 'PRESENT'),
  ],
) {
  return calculateRiskAssessment({
    findings,
    requirements,
    sources: [],
    documentNames: new Map([[documentId, 'registration.pdf']]),
    policy,
  }, { calculatedAt })
}

describe('deterministic risk engine', () => {
  it('returns a zero-risk recommendation when mandatory evidence is present', () => {
    expect(calculate()).toMatchObject({
      riskScore: 0,
      riskCategory: 'LOW',
      recommendation: 'APPROVE',
      factors: [],
      hardStops: [],
    })
  })

  it('adds multiple distinct factors and keeps source page references', () => {
    const result = calculate([
      finding('delivery-a', 'delivery_performance_conflict'),
      finding('delivery-b', 'delivery_performance_conflict'),
    ], [
      ...[
        requirement('supplier-registration', 'PRESENT'),
        requirement('tax-identification', 'PRESENT'),
        requirement('quality-certification', 'PRESENT'),
      ],
      requirement('supplier-registration', 'UNVERIFIED'),
    ])

    expect(result.riskScore).toBe(40)
    expect(result.recommendation).toBe('REVIEW')
    expect(result.factors).toHaveLength(3)
    expect(result.factors[0].evidence[0]).toMatchObject({
      documentName: 'registration.pdf',
      pageNumber: 4,
      quote: 'Registration number: REG-1',
    })
  })

  it('fails closed for missing mandatory evidence and holds even at a low score', () => {
    const result = calculate([], [])

    expect(result.riskScore).toBe(60)
    expect(result.recommendation).toBe('HOLD')
    expect(result.hardStops).toContain('Missing mandatory evidence')
  })

  it('treats a mandatory certificate expiry and critical identity conflict as hard stops', () => {
    const result = calculate([
      finding('identity-conflict', 'registration_identifier_conflict'),
    ], [
      requirement('supplier-registration', 'PRESENT'),
      requirement('tax-identification', 'PRESENT'),
      requirement('quality-certification', 'EXPIRED'),
    ])

    expect(result.riskScore).toBe(45)
    expect(result.recommendation).toBe('HOLD')
    expect(result.hardStops).toHaveLength(2)
  })

  it('deduplicates repeated instances of the same finding', () => {
    const repeated = finding('delivery-a', 'delivery_performance_conflict')
    const result = calculate([repeated, repeated])

    expect(result.riskScore).toBe(15)
    expect(result.factors).toHaveLength(1)
  })

  it('caps accumulated contributions at 100 and reports the capped amount', () => {
    const customPolicy = {
      ...policy,
      rules: [
        { ...policy.rules[0], matcher: { target: 'finding' as const, values: ['certificate_expired'] }, points: 100 },
        { ...policy.rules[1], matcher: { target: 'finding' as const, values: ['registration_identifier_conflict'] }, points: 30 },
        ...policy.rules.slice(2),
      ],
    }
    const result = calculateRiskAssessment({
      findings: [
        finding('expired', 'certificate_expired'),
        finding('identity-conflict', 'registration_identifier_conflict'),
      ],
      requirements: [],
      sources: [],
      documentNames: new Map(),
      policy: customPolicy,
    }, { calculatedAt })

    expect(result.riskScore).toBe(100)
    expect(result.factors.reduce((total, factor) => total + factor.contribution, 0)).toBe(100)
    expect(result.recommendation).toBe('HOLD')
  })

  it('produces the same score and factors for the same snapshot and policy', () => {
    const inputFindings = [finding('delivery-a', 'delivery_performance_conflict')]

    expect(calculate(inputFindings)).toEqual(calculate(inputFindings))
  })
})
