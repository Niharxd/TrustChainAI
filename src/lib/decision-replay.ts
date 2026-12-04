import { z } from 'zod'
import { decisionPolicySchema, type DecisionPolicy } from './decision-policy'
import { riskAssessmentSchema, type RiskAssessment } from './risk-engine'
import type { Database, Json } from '../types/database'

type RiskAssessmentRow = Database['public']['Tables']['risk_assessments']['Row']
type HumanDecisionRow = Database['public']['Tables']['human_decisions']['Row']
type DecisionAuditEntry = Database['public']['Tables']['decision_audit_ledger']['Row']

const sourceReferenceSchema = z.object({
  claimId: z.string().uuid(),
  documentId: z.string().uuid(),
  pageNumber: z.number().int().positive().nullable(),
  sourceQuote: z.string().nullable(),
  value: z.string().nullable(),
}).passthrough()

export type DecisionReplaySource = {
  claimId: string
  documentId: string
  documentName: string | null
  pageNumber: number | null
  quote: string | null
  value: string | null
}

export type DecisionReplayView = {
  assessment: RiskAssessmentRow
  originalAssessment: RiskAssessment | null
  policy: DecisionPolicy | null
  supplierName: string | null
  caseTitle: string | null
  caseCategory: string | null
  factors: unknown[] | null
  evidenceSnapshot: Json
  sourceReferences: DecisionReplaySource[]
  decisions: HumanDecisionRow[]
  auditEntries: DecisionAuditEntry[]
  warnings: string[]
}

function record(value: Json | undefined): Record<string, Json | undefined> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  return value
}

function stringValue(value: Json | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function snapshotDocuments(value: Json | undefined): Map<string, string> {
  if (!Array.isArray(value)) return new Map()
  return new Map(value.flatMap((item) => {
    const document = record(item)
    const id = stringValue(document?.id)
    const name = stringValue(document?.file_name)
    return id && name ? [[id, name]] : []
  }))
}

export function buildDecisionReplayView(input: {
  organizationId: string
  assessment: RiskAssessmentRow
  decisions: HumanDecisionRow[]
  auditEntries: DecisionAuditEntry[]
}): DecisionReplayView {
  const { assessment, organizationId } = input
  if (assessment.organization_id !== organizationId) {
    throw new Error('The historical assessment is unavailable in this organization.')
  }

  const warnings: string[] = []
  const evidenceSnapshot = assessment.evidence_snapshot
  const evidence = record(evidenceSnapshot)
  if (!evidence) warnings.push('The original evidence snapshot is missing or incomplete.')

  const assessmentResult = riskAssessmentSchema.safeParse(assessment.assessment_snapshot)
  const originalAssessment = assessmentResult.success ? assessmentResult.data : null
  if (!originalAssessment) warnings.push('The original assessment breakdown could not be read from its stored snapshot.')
  else if (
    originalAssessment.riskScore !== assessment.risk_score ||
    originalAssessment.recommendation !== assessment.recommendation ||
    originalAssessment.policy.version !== assessment.policy_version
  ) {
    warnings.push('The stored assessment snapshot does not match the assessment record fields.')
  }

  const policyResult = decisionPolicySchema.safeParse(assessment.policy_snapshot)
  const policy = policyResult.success && policyResult.data.version === assessment.policy_version
    ? policyResult.data
    : null
  if (!policy) warnings.push('The original policy snapshot is missing, invalid, or has a different version.')

  const supplier = record(evidence?.supplier)
  const procurementCase = record(evidence?.procurementCase)
  const documentNames = snapshotDocuments(evidence?.documents)
  const sourceReferences: DecisionReplaySource[] = []
  if (Array.isArray(evidence?.sources)) {
    for (const source of evidence.sources) {
      const parsed = sourceReferenceSchema.safeParse(source)
      if (!parsed.success) {
        warnings.push('Some source references in the evidence snapshot are incomplete.')
        continue
      }
      sourceReferences.push({
        claimId: parsed.data.claimId,
        documentId: parsed.data.documentId,
        documentName: documentNames.get(parsed.data.documentId) ?? null,
        pageNumber: parsed.data.pageNumber,
        quote: parsed.data.sourceQuote,
        value: parsed.data.value,
      })
    }
  } else if (evidence) {
    warnings.push('Source references were not captured in the evidence snapshot.')
  }

  const auditEntries = input.auditEntries.filter((entry) =>
    entry.organization_id === organizationId &&
    ((entry.entity_type === 'risk_assessment' && entry.entity_id === assessment.id) ||
      (entry.entity_type === 'decision_policy' && entry.entity_id === assessment.policy_id))
  ).sort((left, right) => left.sequence_number - right.sequence_number)

  const decisions = input.decisions.filter((decision) =>
    decision.organization_id === organizationId && decision.risk_assessment_id === assessment.id
  ).sort((left, right) =>
    left.decided_at.localeCompare(right.decided_at) || left.created_at.localeCompare(right.created_at)
  )

  const factors = originalAssessment?.factors ??
    (Array.isArray(assessment.risk_factors) ? assessment.risk_factors : null)
  if (!factors) warnings.push('No stored risk breakdown is available.')

  return {
    assessment,
    originalAssessment,
    policy,
    supplierName: stringValue(supplier?.name),
    caseTitle: stringValue(procurementCase?.title),
    caseCategory: stringValue(procurementCase?.category),
    factors,
    evidenceSnapshot,
    sourceReferences,
    decisions,
    auditEntries,
    warnings: [...new Set(warnings)],
  }
}
