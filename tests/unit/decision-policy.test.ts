import { describe, expect, it } from 'vitest'
import {
  createDefaultItHardwarePolicy,
  createNextPolicyVersion,
  decisionPolicySchema,
  newDecisionPolicySchema,
  normalizePolicyCategory,
} from '../../src/lib/decision-policy'
import { calculateRiskAssessment } from '../../src/lib/risk-engine'

const effectiveDate = '2026-01-01T00:00:00.000Z'

describe('decision policy validation and versioning', () => {
  it('rejects duplicate triggers and invalid thresholds', () => {
    const definition = createDefaultItHardwarePolicy(effectiveDate)
    const duplicateTrigger = {
      ...definition,
      rules: [
        ...definition.rules,
        { ...definition.rules[0], id: 'another-expiry-rule' },
      ],
    }

    expect(decisionPolicySchema.safeParse({
      ...definition,
      version: 1,
      enabled: true,
      thresholds: { approveMax: 60, reviewMax: 59 },
    }).success).toBe(false)
    expect(decisionPolicySchema.safeParse({
      ...duplicateTrigger,
      version: 1,
      enabled: true,
    }).success).toBe(false)
  })

  it('creates a new immutable definition with the next version number', () => {
    const definition = createDefaultItHardwarePolicy(effectiveDate)
    const version = createNextPolicyVersion(definition, [{ version: 1 }, { version: 3 }])

    expect(version.version).toBe(4)
    expect(version.name).toBe(definition.name)
    expect(version).not.toBe(definition)
    expect(() => decisionPolicySchema.parse({
      ...version,
      unexpected: 'rewrite',
    })).toThrow()
  })

  it('canonicalizes category labels and keys consistently when creating policies', () => {
    const definition = createDefaultItHardwarePolicy(effectiveDate)
    const inputs = ['IT Hardware', 'it-hardware', ' iT HaRdWaRe ', '\tIT Hardware\n']

    for (const category of inputs) {
      const parsed = newDecisionPolicySchema.parse({ ...definition, category })
      expect(parsed.category).toBe('it-hardware')
      expect(normalizePolicyCategory(category)).toBe(parsed.category)
    }

    const unrelatedCategory = newDecisionPolicySchema.parse({
      ...definition,
      category: 'IT Software',
    })
    expect(unrelatedCategory.category).toBe('it-software')
    expect(unrelatedCategory.category).not.toBe('it-hardware')
  })

  it('rejects future-effective policy versions', () => {
    const futureDefinition = createDefaultItHardwarePolicy(
      new Date(Date.now() + 60_000).toISOString(),
    )

    expect(newDecisionPolicySchema.safeParse(futureDefinition).success).toBe(false)
  })

  it('rejects disabled policies and policies that are not yet effective', () => {
    const base = {
      ...createDefaultItHardwarePolicy(effectiveDate),
      version: 1,
      enabled: true,
    }
    const input = {
      findings: [],
      requirements: [],
      sources: [],
      documentNames: new Map<string, string>(),
    }
    expect(() => calculateRiskAssessment({
      ...input,
      policy: { ...base, enabled: false },
    }, { calculatedAt: new Date('2026-02-01T00:00:00.000Z') })).toThrow('disabled policy')
    expect(() => calculateRiskAssessment({
      ...input,
      policy: { ...base, effectiveDate: '2027-01-01T00:00:00.000Z' },
    }, { calculatedAt: new Date('2026-02-01T00:00:00.000Z') })).toThrow('effective date')
  })
})
