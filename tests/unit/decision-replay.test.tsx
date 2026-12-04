import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../src/types/database'
import { buildDecisionReplayView } from '../../src/lib/decision-replay'
import {
  createDefaultItHardwarePolicy,
  type DecisionPolicy,
} from '../../src/lib/decision-policy'
import { calculateRiskAssessment } from '../../src/lib/risk-engine'
import {
  listRiskAssessmentsPage,
  loadDecisionReplay,
  recordHumanDecision,
  runRiskAssessment,
  type DecisionAuditEntry,
  type HumanDecisionRow,
  type RiskAssessmentRow,
} from '../../src/services/decision-workflow'
import { DecisionReplayWorkspace } from '../../src/pages/DecisionReplayWorkspace'

vi.mock('../../src/services/decision-workflow', () => ({
  listRiskAssessmentsPage: vi.fn(),
  loadDecisionReplay: vi.fn(),
  recordHumanDecision: vi.fn(),
  runRiskAssessment: vi.fn(),
}))

const organizationId = '10000000-0000-4000-8000-000000000001'
const otherOrganizationId = '20000000-0000-4000-8000-000000000002'
const assessmentId = '30000000-0000-4000-8000-000000000003'
const secondAssessmentId = '30000000-0000-4000-8000-000000000004'
const policyId = '40000000-0000-4000-8000-000000000004'
const supplierId = '50000000-0000-4000-8000-000000000005'
const caseId = '60000000-0000-4000-8000-000000000006'
const documentId = '70000000-0000-4000-8000-000000000007'
const claimId = '80000000-0000-4000-8000-000000000008'

function asJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json
}

function createPolicy(): DecisionPolicy {
  return {
    ...createDefaultItHardwarePolicy('2025-01-01T00:00:00.000Z'),
    version: 3,
    enabled: true,
  }
}

function createAssessment(id = assessmentId): RiskAssessmentRow {
  const policy = createPolicy()
  const result = calculateRiskAssessment({
    findings: [],
    requirements: [],
    sources: [],
    documentNames: new Map(),
    policy,
  }, { calculatedAt: new Date('2025-02-01T12:00:00.000Z') })
  return {
    id,
    organization_id: organizationId,
    supplier_id: supplierId,
    procurement_case_id: caseId,
    policy_id: policyId,
    policy_version: policy.version,
    risk_score: result.riskScore,
    risk_category: result.riskCategory,
    recommendation: result.recommendation,
    risk_factors: asJson(result.factors),
    policy_snapshot: asJson(policy),
    evidence_snapshot: asJson({
      supplier: { id: supplierId, name: 'Historical Supplier' },
      procurementCase: {
        id: caseId,
        title: id === assessmentId ? 'Historical Case' : 'Second Historical Case',
        category: 'it-hardware',
      },
      documents: [{ id: documentId, file_name: 'original-evidence.pdf' }],
      sources: [{
        claimId,
        documentId,
        pageNumber: 4,
        sourceQuote: 'Original source quote.',
        value: 'Original value',
        claimKey: 'delivery_performance',
        supplierId,
        reliability: 'SUPPLIER_SUBMITTED',
      }],
    }),
    assessment_snapshot: asJson(result),
    assessed_at: id === assessmentId ? '2025-02-01T12:00:00.000Z' : '2025-01-01T12:00:00.000Z',
    created_at: id === assessmentId ? '2025-02-01T12:00:01.000Z' : '2025-01-01T12:00:01.000Z',
  }
}

function decision(
  id: string,
  decidedAt: string,
  orgId = organizationId,
): HumanDecisionRow {
  return {
    id,
    organization_id: orgId,
    risk_assessment_id: assessmentId,
    reviewer_id: '90000000-0000-4000-8000-000000000009',
    status: 'ON_HOLD',
    notes: `Review recorded at ${decidedAt}`,
    override_reason: 'Documented review reason.',
    decided_at: decidedAt,
    created_at: decidedAt,
  }
}

function auditEntry(
  id: string,
  sequence: number,
  orgId = organizationId,
): DecisionAuditEntry {
  return {
    id,
    organization_id: orgId,
    sequence_number: sequence,
    event_type: 'human_decision.recorded',
    actor_id: null,
    entity_type: 'risk_assessment',
    entity_id: assessmentId,
    occurred_at: `2025-02-01T12:00:${String(sequence).padStart(2, '0')}.000Z`,
    payload: {},
    previous_hash: '0'.repeat(64),
    entry_hash: '1'.repeat(64),
  }
}

afterEach(cleanup)

describe('Decision Replay', () => {
  it('uses the selected assessment original snapshots and performs no writes', async () => {
    const user = userEvent.setup()
    const first = createAssessment()
    const second = createAssessment(secondAssessmentId)
    vi.mocked(listRiskAssessmentsPage).mockResolvedValue({
      assessments: [first, second],
      totalCount: 2,
    })
    vi.mocked(loadDecisionReplay).mockImplementation(async (_orgId, id) => ({
      assessment: id === assessmentId ? first : second,
      decisions: id === assessmentId ? [
        decision('review-later', '2025-02-01T12:02:00.000Z'),
        decision('review-earlier', '2025-02-01T12:01:00.000Z'),
      ] : [],
      auditEntries: id === assessmentId ? [auditEntry('event-2', 2), auditEntry('event-1', 1)] : [],
    }))

    render(<DecisionReplayWorkspace organizationId={organizationId} />)

    expect(await screen.findByRole('heading', { name: 'Historical Case' })).toBeInTheDocument()
    expect(screen.getAllByText(/Historical Supplier/).length).toBeGreaterThan(0)
    expect(screen.getByText('Original source quote.')).toBeInTheDocument()
    expect(screen.getByText('IT Hardware Procurement')).toBeInTheDocument()
    const reviews = within(screen.getByRole('heading', { name: 'Human review history' }).closest('section')!)
      .getAllByText(/Review recorded at/)
    expect(reviews.map((item) => item.textContent)).toEqual([
      'Review recorded at 2025-02-01T12:01:00.000Z',
      'Review recorded at 2025-02-01T12:02:00.000Z',
    ])
    const audit = within(screen.getByRole('heading', { name: 'Related audit events' }).closest('section')!)
      .getAllByText(/human_decision\.recorded/)
    expect(audit[0].textContent).toContain('#1')
    expect(audit[1].textContent).toContain('#2')
    expect(screen.getAllByText('Documented review reason.')).toHaveLength(2)

    await user.selectOptions(screen.getByLabelText('Historical assessment'), secondAssessmentId)
    await waitFor(() => expect(loadDecisionReplay).toHaveBeenLastCalledWith(organizationId, secondAssessmentId))
    expect(await screen.findByRole('heading', { name: 'Second Historical Case' })).toBeInTheDocument()
    expect(runRiskAssessment).not.toHaveBeenCalled()
    expect(recordHumanDecision).not.toHaveBeenCalled()
  })

  it('shows review records in timestamp order and ledger entries in sequence order', () => {
    const view = buildDecisionReplayView({
      organizationId,
      assessment: createAssessment(),
      decisions: [
        decision('review-later', '2025-02-01T12:02:00.000Z'),
        decision('review-earlier', '2025-02-01T12:01:00.000Z'),
        decision('review-other-org', '2025-02-01T12:00:00.000Z', otherOrganizationId),
      ],
      auditEntries: [
        auditEntry('event-3', 3),
        auditEntry('event-1', 1),
        auditEntry('event-other-org', 0, otherOrganizationId),
      ],
    })

    expect(view.decisions.map((row) => row.id)).toEqual(['review-earlier', 'review-later'])
    expect(view.decisions[0].override_reason).toBe('Documented review reason.')
    expect(view.auditEntries.map((row) => row.sequence_number)).toEqual([1, 3])
  })

  it('reports incomplete historical snapshots without substituting current data', () => {
    const incomplete = {
      ...createAssessment(),
      policy_snapshot: {},
      evidence_snapshot: {},
      assessment_snapshot: {},
    }

    const view = buildDecisionReplayView({
      organizationId,
      assessment: incomplete,
      decisions: [],
      auditEntries: [],
    })

    expect(view.originalAssessment).toBeNull()
    expect(view.policy).toBeNull()
    expect(view.sourceReferences).toEqual([])
    expect(view.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('assessment breakdown'),
      expect.stringContaining('policy snapshot'),
      expect.stringContaining('Source references'),
    ]))
  })

  it('rejects a selected assessment from another organization', () => {
    expect(() => buildDecisionReplayView({
      organizationId,
      assessment: { ...createAssessment(), organization_id: otherOrganizationId },
      decisions: [],
      auditEntries: [],
    })).toThrow('The historical assessment is unavailable in this organization.')
  })
})
