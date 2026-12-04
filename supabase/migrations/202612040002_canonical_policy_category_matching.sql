create or replace function public.record_risk_assessment(
  p_organization_id uuid,
  p_actor_id uuid,
  p_supplier_id uuid,
  p_procurement_case_id uuid,
  p_policy_id uuid,
  p_policy_version integer,
  p_risk_score integer,
  p_risk_category text,
  p_recommendation text,
  p_risk_factors jsonb,
  p_policy_snapshot jsonb,
  p_evidence_snapshot jsonb,
  p_assessment_snapshot jsonb,
  p_assessed_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assessment_id uuid;
  v_policy public.decision_policies%rowtype;
  v_case_category text;
  v_case_supplier_id uuid;
  v_approve_max integer;
  v_review_max integer;
  v_expected_recommendation text;
  v_expected_category text;
  v_contribution_total integer;
begin
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = p_actor_id
      and role in ('owner', 'admin', 'analyst')
  ) then
    raise exception 'You are not authorized to assess cases in this organization.'
      using errcode = '42501';
  end if;

  select category, supplier_id into v_case_category, v_case_supplier_id
  from public.procurement_cases
  where id = p_procurement_case_id and organization_id = p_organization_id;
  if not found or v_case_supplier_id <> p_supplier_id then
    raise exception 'The supplier and procurement case do not match this organization.'
      using errcode = '22023';
  end if;

  select * into v_policy
  from public.decision_policies
  where id = p_policy_id
    and organization_id = p_organization_id
    and version = p_policy_version
    and is_active
  for share;
  if not found or v_policy.effective_at > p_assessed_at then
    raise exception 'The active policy version is unavailable or not yet effective.'
      using errcode = '22023';
  end if;
  v_case_category := pg_catalog.lower(coalesce(v_case_category, ''));
  v_case_category := pg_catalog.regexp_replace(v_case_category, '[^a-z0-9]+', '-', 'g');
  v_case_category := pg_catalog.btrim(v_case_category, '-');
  if v_case_category = 'it-hardware-procurement' then
    v_case_category := 'it-hardware';
  end if;
  if v_policy.category <> v_case_category then
    raise exception 'The selected policy does not match the procurement category.'
      using errcode = '22023';
  end if;

  v_approve_max := (v_policy.rules -> 'thresholds' ->> 'approveMax')::integer;
  v_review_max := (v_policy.rules -> 'thresholds' ->> 'reviewMax')::integer;
  v_expected_category := case
    when p_risk_score <= v_approve_max then 'LOW'
    when p_risk_score <= v_review_max then 'MEDIUM'
    else 'HIGH'
  end;
  select coalesce(sum((factor ->> 'contribution')::integer), 0)
    into v_contribution_total
  from jsonb_array_elements(p_risk_factors) as factor;
  v_expected_recommendation := case
    when jsonb_typeof(p_assessment_snapshot -> 'hardStops') = 'array'
      and jsonb_array_length(p_assessment_snapshot -> 'hardStops') > 0
      or p_risk_score > v_review_max then 'HOLD'
    when p_risk_score > v_approve_max then 'REVIEW'
    else 'APPROVE'
  end;
  if p_risk_score not between 0 and 100
    or p_recommendation <> v_expected_recommendation
    or p_risk_category <> v_expected_category
    or v_contribution_total <> p_risk_score
    or p_assessment_snapshot ->> 'riskScore' is distinct from p_risk_score::text
    or p_assessment_snapshot ->> 'riskCategory' is distinct from p_risk_category
    or p_assessment_snapshot ->> 'recommendation' is distinct from p_recommendation
    or p_assessment_snapshot -> 'policy' ->> 'version' is distinct from p_policy_version::text
    or p_assessment_snapshot -> 'factors' is distinct from p_risk_factors
    or p_policy_snapshot ->> 'name' is distinct from v_policy.name
    or p_policy_snapshot ->> 'category' is distinct from v_policy.category
    or p_policy_snapshot ->> 'version' is distinct from p_policy_version::text
    or p_policy_snapshot ->> 'enabled' is distinct from 'true'
    or p_policy_snapshot -> 'mandatoryEvidence' is distinct from v_policy.rules -> 'mandatoryEvidence'
    or p_policy_snapshot -> 'thresholds' is distinct from v_policy.rules -> 'thresholds'
    or p_policy_snapshot -> 'rules' is distinct from v_policy.rules -> 'rules'
    or jsonb_typeof(p_assessment_snapshot -> 'hardStops') is distinct from 'array'
    or jsonb_typeof(p_risk_factors) <> 'array'
    or jsonb_typeof(p_policy_snapshot) <> 'object'
    or jsonb_typeof(p_evidence_snapshot) <> 'object' then
    raise exception 'The risk assessment result is invalid.'
      using errcode = '22023';
  end if;

  insert into public.risk_assessments (
    organization_id, supplier_id, procurement_case_id, policy_id, policy_version,
    risk_score, risk_category, recommendation, risk_factors, policy_snapshot,
    evidence_snapshot, assessment_snapshot, assessed_at
  ) values (
    p_organization_id, p_supplier_id, p_procurement_case_id, p_policy_id, p_policy_version,
    p_risk_score, p_risk_category, p_recommendation, p_risk_factors, p_policy_snapshot,
    p_evidence_snapshot, p_assessment_snapshot, p_assessed_at
  ) returning id into v_assessment_id;

  perform public.append_decision_audit_event(
    p_organization_id,
    'risk_assessment.created',
    p_actor_id,
    'risk_assessment',
    v_assessment_id,
    jsonb_build_object(
      'supplier_id', p_supplier_id,
      'procurement_case_id', p_procurement_case_id,
      'policy_id', p_policy_id,
      'policy_version', p_policy_version,
      'risk_score', p_risk_score,
      'recommendation', p_recommendation
    )
  );
  return v_assessment_id;
end;
$$;
