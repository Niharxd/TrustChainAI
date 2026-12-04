import { z } from 'zod'

export const humanDecisionStatuses = [
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'ON_HOLD',
  'NEEDS_MORE_EVIDENCE',
] as const

export type HumanDecisionStatus = typeof humanDecisionStatuses[number]
export type SystemRecommendation = 'APPROVE' | 'REVIEW' | 'HOLD'

export function expectedHumanStatus(recommendation: SystemRecommendation): HumanDecisionStatus {
  if (recommendation === 'APPROVE') return 'APPROVED'
  if (recommendation === 'REVIEW') return 'PENDING_REVIEW'
  return 'ON_HOLD'
}

export const humanReviewInputSchema = z.object({
  recommendation: z.enum(['APPROVE', 'REVIEW', 'HOLD']),
  status: z.enum(humanDecisionStatuses),
  notes: z.string().trim().min(1).max(2000),
  overrideReason: z.string().trim().max(2000).optional(),
}).strict().superRefine((input, context) => {
  if (input.status !== expectedHumanStatus(input.recommendation) && !input.overrideReason?.trim()) {
    context.addIssue({
      code: 'custom',
      path: ['overrideReason'],
      message: 'A reason is required when the human decision differs from the recommendation.',
    })
  }
})
