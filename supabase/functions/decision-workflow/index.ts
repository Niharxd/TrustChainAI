import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'zod'
import {
  decisionPolicySchema,
  newDecisionPolicySchema,
  normalizePolicyCategory,
} from '../../../src/lib/decision-policy.ts'
import { humanDecisionStatuses, humanReviewInputSchema } from '../../../src/lib/human-review.ts'
import { evaluateEvidenceIntelligence } from '../../../src/lib/evidence-intelligence.ts'
import { calculateRiskAssessment } from '../../../src/lib/risk-engine.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assess'), caseId: z.uuid() }).strict(),
  z.object({
    action: z.literal('review'),
    organizationId: z.uuid(),
    assessmentId: z.uuid(),
    status: z.enum(humanDecisionStatuses),
    notes: z.string().trim().min(1).max(2000),
    overrideReason: z.string().trim().max(2000).optional(),
  }).strict(),
  z.object({
    action: z.literal('create_policy'),
    organizationId: z.uuid(),
    policy: newDecisionPolicySchema,
  }).strict(),
  z.object({
    action: z.literal('toggle_policy'),
    organizationId: z.uuid(),
    policyId: z.uuid(),
    enabled: z.boolean(),
  }).strict(),
])

function response(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function serviceError(action: string, error: { message: string }): Response {
  console.error(`${action}: ${error.message}`)
  return response({ error: action }, 500)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405)

  const projectUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const accessToken = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!projectUrl || !anonKey || !serviceRoleKey || !accessToken) {
    return response({ error: 'A valid authenticated Supabase session is required.' }, 401)
  }

  const authClient = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(accessToken)
  if (authError || !user) return response({ error: 'Your session could not be verified. Sign in again.' }, 401)

  let requestJson: unknown
  try {
    requestJson = await request.json()
  } catch {
    return response({ error: 'The decision request must be valid JSON.' }, 400)
  }
  const parsed = requestSchema.safeParse(requestJson)
  if (!parsed.success) return response({ error: 'The decision request is invalid.' }, 400)

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (parsed.data.action === 'assess') {
    const { data: procurementCase, error: caseError } = await admin.from('procurement_cases')
      .select('*').eq('id', parsed.data.caseId).maybeSingle()
    if (caseError) return serviceError('Unable to load the procurement case.', caseError)
    if (!procurementCase) return response({ error: 'The procurement case is unavailable.' }, 404)

    const membership = await getMembership(admin, procurementCase.organization_id, user.id)
    if (membership instanceof Response) return membership
    if (!['owner', 'admin', 'analyst'].includes(membership.role)) {
      return response({ error: 'Your organization role cannot run risk assessments.' }, 403)
    }

    const [{ data: supplier, error: supplierError }, { data: policies, error: policyError }] = await Promise.all([
      admin.from('suppliers').select('*')
        .eq('organization_id', procurementCase.organization_id).eq('id', procurementCase.supplier_id).maybeSingle(),
      admin.from('decision_policies').select('*')
        .eq('organization_id', procurementCase.organization_id)
        .eq('category', normalizePolicyCategory(procurementCase.category))
        .eq('is_active', true)
        .lte('effective_at', new Date().toISOString())
        .order('version', { ascending: false }).limit(1),
    ])
    if (supplierError) return serviceError('Unable to load the case supplier.', supplierError)
    if (!supplier) return response({ error: 'The supplier is unavailable in this organization.' }, 404)
    if (policyError) return serviceError('Unable to load the active policy.', policyError)
    const policyRow = policies?.[0]
    if (!policyRow) return response({ error: 'No enabled, effective policy matches this procurement category.' }, 409)

    const [
      { data: supplierDocuments, count: supplierDocumentCount, error: supplierDocumentError },
      { data: caseDocuments, count: caseDocumentCount, error: caseDocumentError },
    ] = await Promise.all([
      admin.from('evidence_documents').select('*', { count: 'exact' })
        .eq('organization_id', procurementCase.organization_id)
        .eq('supplier_id', supplier.id).is('procurement_case_id', null)
        .order('created_at', { ascending: true }).range(0, 999),
      admin.from('evidence_documents').select('*', { count: 'exact' })
        .eq('organization_id', procurementCase.organization_id)
        .eq('procurement_case_id', procurementCase.id)
        .order('created_at', { ascending: true }).range(0, 999),
    ])
    if (supplierDocumentError) return serviceError('Unable to load supplier evidence.', supplierDocumentError)
    if (caseDocumentError) return serviceError('Unable to load case evidence.', caseDocumentError)
    const documentCount = (supplierDocumentCount ?? 0) + (caseDocumentCount ?? 0)
    if (documentCount > 1000) {
      return response({ error: 'This case has too many evidence documents for one complete assessment. Narrow the case evidence and retry.' }, 413)
    }
    const documents = [...(supplierDocuments ?? []), ...(caseDocuments ?? [])]
      .sort((left, right) => left.created_at.localeCompare(right.created_at))

    const documentIds = documents.map((document) => document.id)
    const { data: claims, count: claimCount, error: claimError } = documentIds.length
      ? await admin.from('evidence_claims').select('*', { count: 'exact' })
        .eq('organization_id', procurementCase.organization_id)
        .in('evidence_document_id', documentIds)
        .order('created_at', { ascending: true }).range(0, 999)
      : { data: [], count: 0, error: null }
    if (claimError) return serviceError('Unable to load extracted evidence claims.', claimError)
    if ((claimCount ?? 0) > 1000) {
      return response({ error: 'This case has too many extracted claims for one complete assessment. Narrow the case evidence and retry.' }, 413)
    }

    const policyRules = policyRow.rules as Record<string, unknown>
    const policyResult = decisionPolicySchema.safeParse({
      name: policyRow.name,
      description: policyRow.description,
      category: policyRow.category,
      version: policyRow.version,
      enabled: policyRow.is_active,
      effectiveDate: policyRow.effective_at,
      mandatoryEvidence: policyRules.mandatoryEvidence,
      thresholds: policyRules.thresholds,
      rules: policyRules.rules,
    })
    if (!policyResult.success) {
      console.error('Stored policy failed validation.', policyResult.error.issues)
      return response({ error: 'The active policy definition is invalid. An administrator must create a valid policy version.' }, 500)
    }

    const evaluatedAt = new Date()
    const intelligence = evaluateEvidenceIntelligence({
      documents,
      claims: claims ?? [],
      suppliers: [supplier],
      cases: [procurementCase],
    }, { evaluatedAt })
    const assessment = calculateRiskAssessment({
      findings: intelligence.findings,
      requirements: intelligence.requirements,
      sources: intelligence.sources,
      documentNames: new Map(documents.map((document) => [document.id, document.file_name])),
      policy: policyResult.data,
    }, { calculatedAt: evaluatedAt })

    const evidenceSnapshot = {
      supplier: {
        id: supplier.id,
        name: supplier.name,
        registration_number: supplier.registration_number,
        tax_identification_number: supplier.tax_identification_number,
        country_code: supplier.country_code,
        status: supplier.status,
      },
      procurementCase: {
        id: procurementCase.id,
        supplier_id: procurementCase.supplier_id,
        title: procurementCase.title,
        category: procurementCase.category,
        status: procurementCase.status,
      },
      documents: documents.map((document) => ({
        id: document.id,
        organization_id: document.organization_id,
        supplier_id: document.supplier_id,
        procurement_case_id: document.procurement_case_id,
        storage_path: document.storage_path,
        file_name: document.file_name,
        document_type: document.document_type,
        extraction_status: document.extraction_status,
        expires_at: document.expires_at,
        created_at: document.created_at,
      })),
      claims: (claims ?? []).map((claim) => ({
        id: claim.id,
        organization_id: claim.organization_id,
        evidence_document_id: claim.evidence_document_id,
        claim_key: claim.claim_key,
        claim_value: claim.claim_value,
        page_number: claim.page_number,
        confidence: claim.confidence,
        created_at: claim.created_at,
      })),
      findings: intelligence.findings,
      requirements: intelligence.requirements,
      sources: intelligence.sources,
    }
    const { data: assessmentId, error: saveError } = await admin.rpc('record_risk_assessment', {
      p_organization_id: procurementCase.organization_id,
      p_actor_id: user.id,
      p_supplier_id: supplier.id,
      p_procurement_case_id: procurementCase.id,
      p_policy_id: policyRow.id,
      p_policy_version: policyResult.data.version,
      p_risk_score: assessment.riskScore,
      p_risk_category: assessment.riskCategory,
      p_recommendation: assessment.recommendation,
      p_risk_factors: assessment.factors,
      p_policy_snapshot: policyResult.data,
      p_evidence_snapshot: evidenceSnapshot,
      p_assessment_snapshot: assessment,
      p_assessed_at: assessment.calculatedAt,
    })
    if (saveError) return serviceError('Unable to persist the risk assessment.', saveError)
    return response({ assessmentId, assessment })
  }

  const membership = await getMembership(admin, parsed.data.organizationId, user.id)
  if (membership instanceof Response) return membership

  if (parsed.data.action === 'review') {
    if (!['owner', 'admin', 'analyst'].includes(membership.role)) {
      return response({ error: 'Your organization role cannot record reviewer decisions.' }, 403)
    }
    const { data: assessment, error: assessmentError } = await admin.from('risk_assessments')
      .select('id, recommendation').eq('id', parsed.data.assessmentId)
      .eq('organization_id', parsed.data.organizationId).maybeSingle()
    if (assessmentError) return serviceError('Unable to load the assessment for review.', assessmentError)
    if (!assessment) return response({ error: 'The risk assessment is unavailable in this organization.' }, 404)
    const reviewerInput = humanReviewInputSchema.safeParse({
      recommendation: assessment.recommendation,
      status: parsed.data.status,
      notes: parsed.data.notes,
      overrideReason: parsed.data.overrideReason,
    })
    if (!reviewerInput.success) return response({ error: reviewerInput.error.issues[0]?.message ?? 'The reviewer decision is invalid.' }, 400)

    const { data: decisionId, error: reviewError } = await admin.rpc('record_human_decision', {
      p_organization_id: parsed.data.organizationId,
      p_actor_id: user.id,
      p_risk_assessment_id: parsed.data.assessmentId,
      p_status: parsed.data.status,
      p_notes: parsed.data.notes,
      p_override_reason: parsed.data.overrideReason?.trim() || null,
    })
    if (reviewError) {
      if (reviewError.code === '22023') return response({ error: reviewError.message }, 400)
      return serviceError('Unable to record the reviewer decision.', reviewError)
    }
    return response({ decisionId })
  }

  if (parsed.data.action === 'create_policy') {
    if (!['owner', 'admin'].includes(membership.role)) {
      return response({ error: 'Only organization owners and admins may create policy versions.' }, 403)
    }
    const policy = parsed.data.policy
    const { data: policyId, error: policyError } = await admin.rpc('create_decision_policy_version', {
      p_organization_id: parsed.data.organizationId,
      p_actor_id: user.id,
      p_name: policy.name,
      p_description: policy.description,
      p_category: policy.category,
      p_effective_at: policy.effectiveDate,
      p_rules: {
        mandatoryEvidence: policy.mandatoryEvidence,
        thresholds: policy.thresholds,
        rules: policy.rules,
      },
    })
    if (policyError) {
      if (policyError.code === '22023') return response({ error: policyError.message }, 400)
      return serviceError('Unable to create the policy version.', policyError)
    }
    return response({ policyId })
  }

  if (!['owner', 'admin'].includes(membership.role)) {
    return response({ error: 'Only organization owners and admins may manage policy activation.' }, 403)
  }
  const { error: toggleError } = await admin.rpc('set_decision_policy_enabled', {
    p_organization_id: parsed.data.organizationId,
    p_actor_id: user.id,
    p_policy_id: parsed.data.policyId,
    p_enabled: parsed.data.enabled,
  })
  if (toggleError) {
    if (toggleError.code === '42501') return response({ error: toggleError.message }, 403)
    if (toggleError.code === 'P0002') return response({ error: toggleError.message }, 404)
    return serviceError('Unable to change policy activation.', toggleError)
  }
  return response({ enabled: parsed.data.enabled })
})

async function getMembership(
  admin: ReturnType<typeof createClient>,
  organizationId: string,
  userId: string,
): Promise<{ role: string } | Response> {
  const { data, error } = await admin.from('organization_members')
    .select('role').eq('organization_id', organizationId).eq('user_id', userId).maybeSingle()
  if (error) return serviceError('Unable to verify organization membership.', error)
  if (!data) return response({ error: 'You are not a member of this organization.' }, 403)
  return data
}
