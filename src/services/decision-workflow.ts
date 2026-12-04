import { z } from 'zod'
import { supabase } from '../lib/supabase'
import type { Database } from '../types/database'
import type { NewDecisionPolicy } from '../lib/decision-policy'
import type { RiskAssessment } from '../lib/risk-engine'

export type RiskAssessmentRow = Database['public']['Tables']['risk_assessments']['Row']
export type HumanDecisionRow = Database['public']['Tables']['human_decisions']['Row']
export type DecisionPolicyRow = Database['public']['Tables']['decision_policies']['Row']
export type DecisionAuditEntry = Database['public']['Tables']['decision_audit_ledger']['Row']

function getClient() {
  if (!supabase) throw new Error('Supabase is not connected.')
  return supabase
}

function fail(action: string, error: { message: string }): never {
  throw new Error(`${action}: ${error.message}`)
}

async function invokeWorkflow<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().functions.invoke<T>('decision-workflow', { body })
  if (error) {
    let message = error.message
    if (error.context instanceof Response) {
      try {
        const payload = await error.context.clone().json() as { error?: unknown }
        if (typeof payload.error === 'string') message = payload.error
      } catch {
        message = error.message
      }
    }
    throw new Error(message)
  }
  if (!data) throw new Error('The decision service returned no response.')
  return data
}

export async function listRiskAssessments(organizationId: string): Promise<RiskAssessmentRow[]> {
  const { data, error } = await getClient().from('risk_assessments').select('*')
    .eq('organization_id', organizationId).order('created_at', { ascending: false }).limit(100)
  if (error) fail('Unable to load risk assessments', error)
  return data
}

export async function listRiskAssessmentsPage(
  organizationId: string,
  offset: number,
  pageSize = 100,
): Promise<{ assessments: RiskAssessmentRow[]; totalCount: number }> {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error('The assessment history page is invalid.')
  }
  const { data, count, error } = await getClient().from('risk_assessments').select('*', { count: 'exact' })
    .eq('organization_id', organizationId)
    .order('assessed_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + pageSize - 1)
  if (error) fail('Unable to load risk assessment history', error)
  return { assessments: data, totalCount: count ?? offset + data.length }
}

export async function loadDecisionReplay(organizationId: string, assessmentId: string): Promise<{
  assessment: RiskAssessmentRow
  decisions: HumanDecisionRow[]
  auditEntries: DecisionAuditEntry[]
} | null> {
  const { data: assessment, error: assessmentError } = await getClient().from('risk_assessments').select('*')
    .eq('organization_id', organizationId).eq('id', assessmentId).maybeSingle()
  if (assessmentError) fail('Unable to load the historical assessment', assessmentError)
  if (!assessment) return null

  const [decisionResult, auditResult] = await Promise.all([
    getClient().from('human_decisions').select('*')
      .eq('organization_id', organizationId).eq('risk_assessment_id', assessment.id)
      .order('decided_at', { ascending: true }),
    getClient().from('decision_audit_ledger').select('*')
      .eq('organization_id', organizationId)
      .in('entity_id', [assessment.id, assessment.policy_id])
      .order('sequence_number', { ascending: true }),
  ])
  if (decisionResult.error) fail('Unable to load historical human decisions', decisionResult.error)
  if (auditResult.error) fail('Unable to load related audit events', auditResult.error)
  return {
    assessment,
    decisions: decisionResult.data,
    auditEntries: auditResult.data,
  }
}

export async function listHumanDecisions(
  organizationId: string,
  assessmentId: string,
): Promise<HumanDecisionRow[]> {
  const { data, error } = await getClient().from('human_decisions').select('*')
    .eq('organization_id', organizationId).eq('risk_assessment_id', assessmentId)
    .order('created_at', { ascending: false }).limit(100)
  if (error) fail('Unable to load reviewer decisions', error)
  return data
}

export async function listDecisionPolicies(organizationId: string): Promise<DecisionPolicyRow[]> {
  const { data, error } = await getClient().from('decision_policies').select('*')
    .eq('organization_id', organizationId).order('category').order('version', { ascending: false }).limit(100)
  if (error) fail('Unable to load procurement policies', error)
  return data
}

export async function listDecisionAuditEntries(organizationId: string): Promise<DecisionAuditEntry[]> {
  const { data, error } = await getClient().from('decision_audit_ledger').select('*')
    .eq('organization_id', organizationId).order('sequence_number', { ascending: false }).limit(200)
  if (error) fail('Unable to load the decision audit ledger', error)
  return data
}

export async function runRiskAssessment(caseId: string): Promise<{ assessmentId: string; assessment: RiskAssessment }> {
  return invokeWorkflow({ action: 'assess', caseId })
}

export async function recordHumanDecision(input: {
  organizationId: string
  assessmentId: string
  status: HumanDecisionRow['status']
  notes: string
  overrideReason?: string
}): Promise<{ decisionId: string }> {
  return invokeWorkflow({ action: 'review', ...input })
}

export async function createPolicyVersion(
  organizationId: string,
  policy: NewDecisionPolicy,
): Promise<{ policyId: string }> {
  return invokeWorkflow({ action: 'create_policy', organizationId, policy })
}

export async function setPolicyEnabled(
  organizationId: string,
  policyId: string,
  enabled: boolean,
): Promise<void> {
  await invokeWorkflow<{ enabled: boolean }>({
    action: 'toggle_policy',
    organizationId,
    policyId,
    enabled,
  })
}

export async function verifyDecisionAuditChain(organizationId: string): Promise<{
  valid: boolean
  entryCount: number
  firstInvalidSequence: number | null
}> {
  const { data, error } = await getClient().rpc('verify_decision_audit_chain', {
    p_organization_id: organizationId,
  })
  if (error) fail('Unable to verify the decision audit ledger', error)
  const result = auditVerificationSchema.safeParse(data)
  if (!result.success) throw new Error('The audit verification response was invalid.')
  return result.data
}

const auditVerificationSchema = z.object({
  valid: z.boolean(),
  entryCount: z.number().int().min(0),
  firstInvalidSequence: z.number().int().positive().nullable(),
}).strict()
