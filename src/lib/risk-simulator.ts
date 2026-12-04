import { z } from 'zod'
import { decisionPolicySchema, type DecisionPolicy } from './decision-policy'
import {
  SOURCE_RELIABILITY_CATEGORIES,
  type EvidenceFinding,
  type EvidenceRequirementResult,
} from './evidence-intelligence'
import { calculateRiskAssessment, parseRiskAssessment, type RiskAssessment } from './risk-engine'

const sourceEvidenceSchema = z.object({
  claimId: z.string().uuid(),
  documentId: z.string().uuid(),
  supplierId: z.string().uuid().nullable(),
  claimKey: z.string(),
  value: z.string().nullable(),
  sourceQuote: z.string().nullable(),
  pageNumber: z.number().int().positive().nullable(),
  extractionConfidence: z.number().min(0).max(1).nullable(),
  reliability: z.enum(SOURCE_RELIABILITY_CATEGORIES),
}).strict()

const findingSchema = z.object({
  id: z.string(),
  type: z.string(),
  severity: z.enum(['low', 'medium', 'high']),
  status: z.enum(['OPEN', 'UNCERTAIN']),
  description: z.string(),
  relatedClaimIds: z.array(z.string().uuid()),
  relatedDocumentIds: z.array(z.string().uuid()),
  sourcePages: z.array(z.object({
    claimId: z.string().uuid(),
    documentId: z.string().uuid(),
    pageNumber: z.number().int().positive(),
  }).strict()),
  sourceEvidence: z.array(sourceEvidenceSchema),
  explanation: z.string(),
  suggestedAction: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  procurementCaseId: z.string().uuid().nullable(),
}).strict()

const requirementSchema = z.object({
  id: z.string(),
  label: z.string(),
  category: z.string(),
  status: z.enum(['PRESENT', 'MISSING', 'EXPIRED', 'UNVERIFIED', 'CONFLICTED']),
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  procurementCaseId: z.string().uuid().nullable(),
  procurementCaseTitle: z.string().nullable(),
  relatedClaimIds: z.array(z.string().uuid()),
  relatedDocumentIds: z.array(z.string().uuid()),
}).strict()

const evidenceSourceSchema = z.object({
  claimId: z.string().uuid(),
  documentId: z.string().uuid(),
  supplierId: z.string().uuid().nullable(),
  claimKey: z.string(),
  value: z.string().nullable(),
  sourceQuote: z.string().nullable(),
  pageNumber: z.number().int().positive().nullable(),
  extractionConfidence: z.number().min(0).max(1).nullable(),
  reliability: z.enum(SOURCE_RELIABILITY_CATEGORIES),
}).strict()

const simulatorEvidenceSchema = z.object({
  findings: z.array(findingSchema),
  requirements: z.array(requirementSchema),
  sources: z.array(evidenceSourceSchema),
  documents: z.array(z.object({
    id: z.string().uuid(),
    file_name: z.string(),
  }).passthrough()),
}).passthrough()

export const riskSimulationOptionsSchema = z.object({
  renewExpiredCertificate: z.boolean(),
  addRegistrationEvidence: z.boolean(),
  resolveAddressConflict: z.boolean(),
  addMissingMandatoryEvidence: z.boolean(),
  approveMax: z.number().int().min(0).max(99),
  reviewMax: z.number().int().min(1).max(100),
}).strict().refine(
  ({ approveMax, reviewMax }) => approveMax < reviewMax,
  { message: 'The review threshold must be higher than the approval threshold.' },
)

export type RiskSimulationOptions = z.infer<typeof riskSimulationOptionsSchema>

export type RiskSimulationInput = {
  evidenceSnapshot: unknown
  policySnapshot: unknown
  originalAssessment: unknown
}

export type RiskSimulationResult = {
  original: RiskAssessment
  simulated: RiskAssessment
  changedFactorIds: string[]
}

export function simulateRiskAssessment(
  input: RiskSimulationInput,
  options: RiskSimulationOptions,
): RiskSimulationResult {
  const parsedOptions = riskSimulationOptionsSchema.parse(options)
  const evidence = simulatorEvidenceSchema.parse(input.evidenceSnapshot)
  const policy = decisionPolicySchema.parse(input.policySnapshot)
  const savedAssessment = parseRiskAssessment(input.originalAssessment)
  const recomputedOriginal = calculateRiskAssessment({
    findings: evidence.findings,
    requirements: evidence.requirements,
    sources: evidence.sources,
    documentNames: new Map(evidence.documents.map((document) => [document.id, document.file_name])),
    policy,
  }, { calculatedAt: new Date(savedAssessment.calculatedAt) })
  if (canonicalJson(recomputedOriginal) !== canonicalJson(savedAssessment)) {
    throw new Error('The saved assessment cannot be reproduced from its stored evidence and policy snapshot.')
  }

  const original = savedAssessment
  const hypotheticalPolicy: DecisionPolicy = decisionPolicySchema.parse({
    ...policy,
    thresholds: {
      approveMax: parsedOptions.approveMax,
      reviewMax: parsedOptions.reviewMax,
    },
  })
  const certificateDocumentIds = new Set(evidence.requirements
    .filter((requirement) => requirement.id.endsWith(':quality-certification'))
    .flatMap((requirement) => requirement.relatedDocumentIds))
  const simulatedRequirements: EvidenceRequirementResult[] = evidence.requirements.map((requirement) => {
    const requirementId = requirement.id.split(':').at(-1)
    const shouldRenew = parsedOptions.renewExpiredCertificate &&
      requirementId === 'quality-certification' && requirement.status === 'EXPIRED'
    const shouldAddRegistration = parsedOptions.addRegistrationEvidence &&
      requirementId === 'supplier-registration' &&
      (requirement.status === 'MISSING' || requirement.status === 'UNVERIFIED')
    const shouldAddAnyMissing = parsedOptions.addMissingMandatoryEvidence &&
      hypotheticalPolicy.mandatoryEvidence.includes(requirementId ?? '') &&
      (requirement.status === 'MISSING' || requirement.status === 'UNVERIFIED')
    const shouldResolveAddress = parsedOptions.resolveAddressConflict &&
      requirementId?.includes('address') && requirement.status === 'CONFLICTED'
    return shouldRenew || shouldAddRegistration || shouldAddAnyMissing || shouldResolveAddress
      ? { ...requirement, status: 'PRESENT' as const }
      : { ...requirement }
  })

  const simulatedFindings: EvidenceFinding[] = evidence.findings.filter((finding) => {
    if (parsedOptions.resolveAddressConflict && finding.type === 'registered_address_conflict') return false
    if (parsedOptions.renewExpiredCertificate &&
      (finding.type === 'certificate_expired' ||
        finding.type === 'evidence_document_expired' &&
          finding.relatedDocumentIds.some((id) => certificateDocumentIds.has(id)))) return false
    const registrationFinding = ['registration_identifier_missing', 'registration_identifier_unverified']
      .includes(finding.type)
    if (parsedOptions.addRegistrationEvidence && registrationFinding) return false
    const mandatoryRequirementFinding = ['missing_evidence', 'unverified_evidence'].includes(finding.type) &&
      hypotheticalPolicy.mandatoryEvidence.some((id) => finding.id.endsWith(`:${id}`))
    if (parsedOptions.addMissingMandatoryEvidence && mandatoryRequirementFinding) return false
    return true
  })

  const simulated = calculateRiskAssessment({
    findings: simulatedFindings,
    requirements: simulatedRequirements,
    sources: evidence.sources,
    documentNames: new Map(evidence.documents.map((document) => [document.id, document.file_name])),
    policy: hypotheticalPolicy,
  }, { calculatedAt: new Date(original.calculatedAt) })
  const originalFactors = new Map(original.factors.map((factor) => [factor.id, factor]))
  const simulatedFactors = new Map(simulated.factors.map((factor) => [factor.id, factor]))
  const changedFactorIds = [...new Set([...originalFactors.keys(), ...simulatedFactors.keys()])]
    .filter((factorId) => canonicalJson(originalFactors.get(factorId)) !== canonicalJson(simulatedFactors.get(factorId)))

  return { original, simulated, changedFactorIds }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}
