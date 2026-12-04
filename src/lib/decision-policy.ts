import { z } from 'zod'

const ruleMatcherSchema = z.discriminatedUnion('target', [
  z.object({
    target: z.literal('finding'),
    values: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
  }).strict(),
  z.object({
    target: z.literal('requirement'),
    values: z.array(z.enum(['MISSING', 'EXPIRED', 'UNVERIFIED', 'CONFLICTED'])).min(1).max(4),
  }).strict(),
])

const policyRuleSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  matcher: ruleMatcherSchema,
  points: z.number().int().min(0).max(100),
  hardStop: z.boolean(),
}).strict()

const riskThresholdsSchema = z.object({
  approveMax: z.number().int().min(0).max(99),
  reviewMax: z.number().int().min(1).max(100),
}).strict().refine(
  ({ approveMax, reviewMax }) => approveMax < reviewMax,
  { message: 'The review threshold must be higher than the approval threshold.' },
)

const policyDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000),
  category: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  effectiveDate: z.string().datetime({ offset: true }),
  mandatoryEvidence: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).max(50),
  thresholds: riskThresholdsSchema,
  rules: z.array(policyRuleSchema).max(100),
}).strict()

function validatePolicyDefinition(
  policy: Pick<z.infer<typeof policyDefinitionSchema>, 'mandatoryEvidence' | 'rules'>,
  context: z.RefinementCtx,
) {
  const ruleIds = new Set<string>()
  const selectors = new Set<string>()
  for (const [index, rule] of policy.rules.entries()) {
    if (ruleIds.has(rule.id)) {
      context.addIssue({ code: 'custom', path: ['rules', index, 'id'], message: 'Rule IDs must be unique.' })
    }
    ruleIds.add(rule.id)

    const values = new Set<string>()
    for (const value of rule.matcher.values) {
      if (values.has(value)) {
        context.addIssue({ code: 'custom', path: ['rules', index, 'matcher', 'values'], message: 'A rule cannot repeat a trigger.' })
      }
      values.add(value)
      const selector = `${rule.matcher.target}:${value}`
      if (selectors.has(selector)) {
        context.addIssue({ code: 'custom', path: ['rules', index, 'matcher', 'values'], message: 'A trigger can belong to only one rule.' })
      }
      selectors.add(selector)
    }
  }

  const requirements = new Set<string>()
  for (const [index, requirement] of policy.mandatoryEvidence.entries()) {
    if (requirements.has(requirement)) {
      context.addIssue({ code: 'custom', path: ['mandatoryEvidence', index], message: 'Mandatory evidence IDs must be unique.' })
    }
    requirements.add(requirement)
  }
}

export const decisionPolicySchema = z.object({
  ...policyDefinitionSchema.shape,
  version: z.number().int().positive(),
  enabled: z.boolean(),
}).strict().superRefine(validatePolicyDefinition)

export type DecisionPolicy = Readonly<z.infer<typeof decisionPolicySchema>>
export type DecisionPolicyRule = DecisionPolicy['rules'][number]
export const newDecisionPolicySchema = policyDefinitionSchema.extend({
  category: z.string().trim().min(1)
    .transform(normalizePolicyCategory)
    .pipe(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
})
  .superRefine(validatePolicyDefinition)
  .refine(
    (policy) => Date.parse(policy.effectiveDate) <= Date.now(),
    { path: ['effectiveDate'], message: 'A policy cannot become effective in the future.' },
  )
export type NewDecisionPolicy = Readonly<z.infer<typeof newDecisionPolicySchema>>

export function normalizePolicyCategory(category: string | null | undefined): string {
  const normalized = category?.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') ?? ''
  return normalized === 'it-hardware-procurement' ? 'it-hardware' : normalized
}

export function createNextPolicyVersion(
  definition: NewDecisionPolicy,
  existingVersions: readonly Pick<DecisionPolicy, 'version'>[],
): DecisionPolicy {
  const nextVersion = existingVersions.reduce((highest, policy) => Math.max(highest, policy.version), 0) + 1
  return decisionPolicySchema.parse({
    ...definition,
    version: nextVersion,
    enabled: true,
  })
}

export function createDefaultItHardwarePolicy(effectiveDate = new Date().toISOString()): NewDecisionPolicy {
  return {
    name: 'IT Hardware Procurement',
    description: 'Illustrative organization policy. Points and thresholds are configurable and are not industry standards.',
    category: 'it-hardware',
    effectiveDate,
    mandatoryEvidence: ['supplier-registration', 'tax-identification', 'quality-certification'],
    thresholds: { approveMax: 29, reviewMax: 59 },
    rules: [
      {
        id: 'expired-mandatory-evidence',
        label: 'Expired mandatory evidence',
        description: 'A required document or source-backed certificate expiry is past its expiry date.',
        matcher: { target: 'requirement', values: ['EXPIRED'] },
        points: 25,
        hardStop: true,
      },
      {
        id: 'conflicting-identity-evidence',
        label: 'Conflicting critical identity evidence',
        description: 'Critical supplier identity evidence contains a deterministic contradiction.',
        matcher: {
          target: 'finding',
          values: ['legal_name_conflict', 'registration_identifier_conflict', 'tax_identifier_conflict'],
        },
        points: 20,
        hardStop: true,
      },
      {
        id: 'missing-mandatory-evidence',
        label: 'Missing mandatory evidence',
        description: 'A mandatory evidence requirement has no supporting source.',
        matcher: { target: 'requirement', values: ['MISSING'] },
        points: 20,
        hardStop: true,
      },
      {
        id: 'delivery-performance-conflict',
        label: 'Delivery performance concerns',
        description: 'Source-backed delivery performance claims conflict.',
        matcher: { target: 'finding', values: ['delivery_performance_conflict'] },
        points: 15,
        hardStop: false,
      },
      {
        id: 'unverified-mandatory-evidence',
        label: 'Unverified mandatory evidence',
        description: 'A potentially relevant mandatory submission is not yet verified.',
        matcher: { target: 'requirement', values: ['UNVERIFIED'] },
        points: 10,
        hardStop: false,
      },
    ],
  }
}
