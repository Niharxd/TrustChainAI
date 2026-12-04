import { describe, expect, it } from 'vitest'
import type { EvidenceFinding, EvidenceRequirementResult } from '../../src/lib/evidence-intelligence'
import { createDefaultItHardwarePolicy } from '../../src/lib/decision-policy'
import { calculateRiskAssessment } from '../../src/lib/risk-engine'
import { simulateRiskAssessment, type RiskSimulationOptions } from '../../src/lib/risk-simulator'

const supplierId = 'c0a80123-4567-489a-9abc-123456789abc'
const caseId = 'd0a80123-4567-489a-9abc-123456789abc'
const calculatedAt = new Date('2026-12-04T06:00:00.000Z')
const policy = {
  ...createDefaultItHardwarePolicy('2026-01-01T00:00:00.000Z'),
  version: 1,
  enabled: true,
}

function missingRequirement(id: string): EvidenceRequirementResult {
  return {
    id: `${supplierId}:${caseId}:${id}`,
    label: id,
    category: 'IT Hardware',
    status: 'MISSING',
    supplierId,
    supplierName: 'Northstar',
    procurementCaseId: caseId,
    procurementCaseTitle: 'Hardware renewal',
    relatedClaimIds: [],
    relatedDocumentIds: [],
  }
}

function identityConflict(): EvidenceFinding {
  return {
    id: 'registration_identifier_conflict:case',
    type: 'registration_identifier_conflict',
    severity: 'high',
    status: 'OPEN',
    description: 'Supplier registration identifiers differ.',
    relatedClaimIds: [],
    relatedDocumentIds: [],
    sourcePages: [],
    sourceEvidence: [],
    explanation: 'Two submitted registration identifiers conflict.',
    suggestedAction: 'Ask a reviewer to confirm the authoritative identifier.',
    createdAt: calculatedAt.toISOString(),
    supplierId,
    supplierName: 'Northstar',
    procurementCaseId: caseId,
  }
}

function options(overrides: Partial<RiskSimulationOptions> = {}): RiskSimulationOptions {
  return {
    renewExpiredCertificate: false,
    addRegistrationEvidence: false,
    resolveAddressConflict: false,
    addMissingMandatoryEvidence: false,
    approveMax: policy.thresholds.approveMax,
    reviewMax: policy.thresholds.reviewMax,
    ...overrides,
  }
}

function setup(findings: EvidenceFinding[] = []) {
  const requirements = [
    missingRequirement('supplier-registration'),
    missingRequirement('tax-identification'),
    missingRequirement('quality-certification'),
  ]
  const evidenceSnapshot = {
    findings,
    requirements,
    sources: [],
    documents: [],
  }
  const originalAssessment = calculateRiskAssessment({
    findings,
    requirements,
    sources: [],
    documentNames: new Map(),
    policy,
  }, { calculatedAt })
  return {
    evidenceSnapshot,
    originalAssessment,
    policySnapshot: policy,
    originalSerialized: structuredClone(evidenceSnapshot),
  }
}

describe('hypothetical risk simulator', () => {
  it('updates the hypothetical score when missing mandatory evidence is supplied', () => {
    const snapshot = setup()
    const result = simulateRiskAssessment(snapshot, options({ addMissingMandatoryEvidence: true }))

    expect(result.original.riskScore).toBe(60)
    expect(result.simulated.riskScore).toBe(0)
    expect(result.changedFactorIds).toHaveLength(3)
  })

  it('does not mutate the source evidence or saved assessment', () => {
    const snapshot = setup()
    const originalAssessmentCopy = structuredClone(snapshot.originalAssessment)

    simulateRiskAssessment(snapshot, options({ addMissingMandatoryEvidence: true }))

    expect(snapshot.evidenceSnapshot).toEqual(snapshot.originalSerialized)
    expect(snapshot.originalAssessment).toEqual(originalAssessmentCopy)
  })

  it('keeps remaining hard stops enforced in a hypothetical scenario', () => {
    const snapshot = setup([identityConflict()])
    const result = simulateRiskAssessment(snapshot, options({ addMissingMandatoryEvidence: true }))

    expect(result.simulated.riskScore).toBe(20)
    expect(result.simulated.recommendation).toBe('HOLD')
    expect(result.simulated.hardStops).toContain('Conflicting critical identity evidence')
  })

  it('recalculates thresholds without changing the saved policy snapshot', () => {
    const snapshot = setup()
    const result = simulateRiskAssessment(snapshot, options({
      addMissingMandatoryEvidence: true,
      approveMax: 0,
      reviewMax: 10,
    }))

    expect(result.simulated.recommendation).toBe('APPROVE')
    expect(snapshot.policySnapshot.thresholds).toEqual({ approveMax: 29, reviewMax: 59 })
  })
})
