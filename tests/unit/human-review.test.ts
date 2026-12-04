import { describe, expect, it } from 'vitest'
import { humanReviewInputSchema } from '../../src/lib/human-review'

describe('human decision workflow validation', () => {
  it('records approval separately from an approve recommendation', () => {
    expect(humanReviewInputSchema.parse({
      recommendation: 'APPROVE',
      status: 'APPROVED',
      notes: 'Reviewed the source documents and policy factors.',
    })).toMatchObject({
      recommendation: 'APPROVE',
      status: 'APPROVED',
    })
  })

  it('allows rejection and hold decisions when the reviewer explains the override', () => {
    for (const status of ['REJECTED', 'ON_HOLD', 'NEEDS_MORE_EVIDENCE'] as const) {
      expect(humanReviewInputSchema.safeParse({
        recommendation: 'APPROVE',
        status,
        notes: 'Reviewer assessment is complete.',
        overrideReason: 'The supplier did not satisfy the procurement requirements.',
      }).success).toBe(true)
    }
  })

  it('rejects a decision that differs from the recommendation without an override reason', () => {
    expect(humanReviewInputSchema.safeParse({
      recommendation: 'HOLD',
      status: 'APPROVED',
      notes: 'The risk seems low.',
    }).success).toBe(false)
  })

  it('requires a non-empty reviewer note and preserves the original recommendation', () => {
    expect(humanReviewInputSchema.safeParse({
      recommendation: 'REVIEW',
      status: 'PENDING_REVIEW',
      notes: '   ',
    }).success).toBe(false)
    expect(humanReviewInputSchema.parse({
      recommendation: 'HOLD',
      status: 'ON_HOLD',
      notes: 'A policy hard stop remains.',
    }).recommendation).toBe('HOLD')
  })
})
