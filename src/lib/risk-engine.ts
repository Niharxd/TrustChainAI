import { z } from 'zod'
import type {
  EvidenceFinding,
  EvidenceRequirementResult,
  EvidenceSourceRecord,
} from './evidence-intelligence.ts'
import { decisionPolicySchema, type DecisionPolicy, type DecisionPolicyRule } from './decision-policy.ts'

export type RiskEvidenceReference = {
  documentId: string
  documentName: string | null
  claimId: string | null
  pageNumber: number | null
  quote: string | null
  value: string | null
}

export type RiskFactor = {
  id: string
  ruleId: string
  label: string
  explanation: string
  configuredPoints: number
  contribution: number
  hardStop: boolean
  evidence: RiskEvidenceReference[]
}

export type RiskAssessment = {
  riskScore: number
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH'
  recommendation: 'APPROVE' | 'REVIEW' | 'HOLD'
  factors: RiskFactor[]
  hardStops: string[]
  policy: Pick<DecisionPolicy, 'name' | 'category' | 'version' | 'thresholds' | 'mandatoryEvidence'>
  calculatedAt: string
}

type RequirementStatus = EvidenceRequirementResult['status']

const riskEvidenceReferenceSchema = z.object({
  documentId: z.string().uuid(),
  documentName: z.string().nullable(),
  claimId: z.string().uuid().nullable(),
  pageNumber: z.number().int().positive().nullable(),
  quote: z.string().nullable(),
  value: z.string().nullable(),
}).strict()

export const riskAssessmentSchema = z.object({
  riskScore: z.number().int().min(0).max(100),
  riskCategory: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  recommendation: z.enum(['APPROVE', 'REVIEW', 'HOLD']),
  factors: z.array(z.object({
    id: z.string().min(1),
    ruleId: z.string().min(1),
    label: z.string().min(1),
    explanation: z.string().min(1),
    configuredPoints: z.number().int().min(0).max(100),
    contribution: z.number().int().min(0).max(100),
    hardStop: z.boolean(),
    evidence: z.array(riskEvidenceReferenceSchema),
  }).strict()),
  hardStops: z.array(z.string()),
  policy: z.object({
    name: z.string(),
    category: z.string(),
    version: z.number().int().positive(),
    thresholds: z.object({ approveMax: z.number().int(), reviewMax: z.number().int() }).strict(),
    mandatoryEvidence: z.array(z.string()),
  }).strict(),
  calculatedAt: z.string().datetime({ offset: true }),
}).strict()

export function parseRiskAssessment(value: unknown): RiskAssessment {
  return riskAssessmentSchema.parse(value)
}

function uniqueReferences(references: RiskEvidenceReference[]): RiskEvidenceReference[] {
  const unique = new Map<string, RiskEvidenceReference>()
  for (const reference of references) {
    const key = `${reference.documentId}:${reference.claimId ?? ''}:${reference.pageNumber ?? ''}`
    if (!unique.has(key)) unique.set(key, reference)
  }
  return [...unique.values()]
}

function ruleTriggers(
  rule: DecisionPolicyRule,
  finding: EvidenceFinding | undefined,
  requirementStatus: RequirementStatus | undefined,
): boolean {
  if (rule.matcher.target === 'finding') {
    return finding !== undefined && rule.matcher.values.includes(finding.type)
  }
  return requirementStatus !== undefined && requirementStatus !== 'PRESENT' &&
    rule.matcher.values.includes(requirementStatus)
}

export function calculateRiskAssessment(input: {
  findings: readonly EvidenceFinding[]
  requirements: readonly EvidenceRequirementResult[]
  sources: readonly EvidenceSourceRecord[]
  documentNames: ReadonlyMap<string, string>
  policy: DecisionPolicy
}, options: { calculatedAt?: Date } = {}): RiskAssessment {
  const policy = decisionPolicySchema.parse(input.policy)
  const calculatedAt = options.calculatedAt ?? new Date()
  if (!policy.enabled) throw new Error('Cannot assess risk using a disabled policy version.')
  if (Date.parse(policy.effectiveDate) > calculatedAt.getTime()) {
    throw new Error('Cannot assess risk before the policy effective date.')
  }

  const orderedFindings = [...input.findings].sort((a, b) => a.id.localeCompare(b.id))
  const mandatoryIds = new Set(policy.mandatoryEvidence)
  const mandatoryRequirements = input.requirements.filter((requirement) => {
    const requirementKey = requirement.id.split(':').at(-1)
    return requirementKey !== undefined && mandatoryIds.has(requirementKey)
  }).sort((a, b) => a.id.localeCompare(b.id))

  const presentMandatoryIds = new Set(mandatoryRequirements.map((requirement) => requirement.id.split(':').at(-1)))
  const requirementsToEvaluate = [
    ...mandatoryRequirements,
    ...policy.mandatoryEvidence
      .filter((id) => !presentMandatoryIds.has(id))
      .map((id) => ({
        id: `missing:${id}`,
        label: id,
        category: policy.category,
        status: 'MISSING' as const,
        supplierId: '',
        supplierName: '',
        procurementCaseId: null,
        procurementCaseTitle: null,
        relatedClaimIds: [],
        relatedDocumentIds: [],
      })),
  ]

  const sourcesByClaim = new Map(input.sources.map((source) => [source.claimId, source]))
  const factors: RiskFactor[] = []
  const seenFactors = new Set<string>()
  let score = 0

  const addFactor = (
    rule: DecisionPolicyRule,
    triggerId: string,
    explanation: string,
    references: RiskEvidenceReference[],
  ) => {
    const id = `${rule.id}:${triggerId}`
    if (seenFactors.has(id)) return
    seenFactors.add(id)
    const contribution = Math.min(rule.points, 100 - score)
    score += contribution
    factors.push({
      id,
      ruleId: rule.id,
      label: rule.label,
      explanation,
      configuredPoints: rule.points,
      contribution,
      hardStop: rule.hardStop,
      evidence: uniqueReferences(references),
    })
  }

  for (const rule of policy.rules) {
    if (rule.matcher.target === 'finding') {
      for (const finding of orderedFindings) {
        if (!ruleTriggers(rule, finding, undefined)) continue
        const references: RiskEvidenceReference[] = finding.sourceEvidence.map((source) => ({
          documentId: source.documentId,
          documentName: input.documentNames.get(source.documentId) ?? null,
          claimId: source.claimId,
          pageNumber: source.pageNumber,
          quote: source.sourceQuote,
          value: source.value,
        }))
        for (const documentId of finding.relatedDocumentIds) {
          references.push({
            documentId,
            documentName: input.documentNames.get(documentId) ?? null,
            claimId: null,
            pageNumber: null,
            quote: null,
            value: null,
          })
        }
        addFactor(rule, `finding:${finding.id}`, `${rule.description} ${finding.explanation} ${finding.suggestedAction}`, references)
      }
      continue
    }

    for (const requirement of requirementsToEvaluate) {
      if (!ruleTriggers(rule, undefined, requirement.status)) continue
      const references: RiskEvidenceReference[] = requirement.relatedClaimIds.flatMap((claimId) => {
        const source = sourcesByClaim.get(claimId)
        if (!source) return []
        return [{
          documentId: source.documentId,
          documentName: input.documentNames.get(source.documentId) ?? null,
          claimId: source.claimId,
          pageNumber: source.pageNumber,
          quote: source.sourceQuote,
          value: source.value,
        }]
      })
      for (const documentId of requirement.relatedDocumentIds) {
        references.push({
          documentId,
          documentName: input.documentNames.get(documentId) ?? null,
          claimId: null,
          pageNumber: null,
          quote: null,
          value: null,
        })
      }
      addFactor(
        rule,
        `requirement:${requirement.id}`,
        `${rule.description} ${requirement.label} is ${requirement.status.toLowerCase()} for this procurement case.`,
        references,
      )
    }
  }

  const hardStops = factors.filter((factor) => factor.hardStop).map((factor) => factor.label)
  const recommendation = hardStops.length > 0 || score > policy.thresholds.reviewMax
    ? 'HOLD'
    : score > policy.thresholds.approveMax ? 'REVIEW' : 'APPROVE'

  return riskAssessmentSchema.parse({
    riskScore: Math.min(score, 100),
    riskCategory: score <= policy.thresholds.approveMax
      ? 'LOW'
      : score <= policy.thresholds.reviewMax ? 'MEDIUM' : 'HIGH',
    recommendation,
    factors,
    hardStops: [...new Set(hardStops)],
    policy: {
      name: policy.name,
      category: policy.category,
      version: policy.version,
      thresholds: policy.thresholds,
      mandatoryEvidence: policy.mandatoryEvidence,
    },
    calculatedAt: calculatedAt.toISOString(),
  })
}
