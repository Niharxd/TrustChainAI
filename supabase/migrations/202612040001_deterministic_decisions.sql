create extension if not exists pgcrypto with schema extensions;

alter table public.decision_policies
  add column description text not null default '',
  add column category text not null default 'default'
    check (category ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column effective_at timestamptz not null default now();

create index decision_policies_category_active_idx
  on public.decision_policies (organization_id, category, is_active, version desc);

create table public.risk_assessments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  supplier_id uuid not null,
  procurement_case_id uuid not null,
  policy_id uuid not null,
  policy_version integer not null check (policy_version > 0),
  risk_score integer not null check (risk_score between 0 and 100),
  risk_category text not null check (risk_category in ('LOW', 'MEDIUM', 'HIGH')),
  recommendation text not null check (recommendation in ('APPROVE', 'REVIEW', 'HOLD')),
  risk_factors jsonb not null check (jsonb_typeof(risk_factors) = 'array'),
  policy_snapshot jsonb not null check (jsonb_typeof(policy_snapshot) = 'object'),
  evidence_snapshot jsonb not null check (jsonb_typeof(evidence_snapshot) = 'object'),
  assessment_snapshot jsonb not null check (jsonb_typeof(assessment_snapshot) = 'object'),
  assessed_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete restrict,
  foreign key (procurement_case_id, organization_id)
    references public.procurement_cases (id, organization_id) on delete restrict,
  foreign key (policy_id, organization_id)
    references public.decision_policies (id, organization_id) on delete restrict
);

create index risk_assessments_org_created_idx
  on public.risk_assessments (organization_id, created_at desc);
create index risk_assessments_case_created_idx
  on public.risk_assessments (procurement_case_id, created_at desc);

create table public.human_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  risk_assessment_id uuid not null,
  reviewer_id uuid not null references public.profiles (id) on delete restrict,
  status text not null check (status in (
    'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ON_HOLD', 'NEEDS_MORE_EVIDENCE'
  )),
  notes text not null check (length(btrim(notes)) between 1 and 2000),
  override_reason text check (override_reason is null or length(btrim(override_reason)) between 1 and 2000),
  decided_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (risk_assessment_id, organization_id)
    references public.risk_assessments (id, organization_id) on delete restrict
);

create index human_decisions_assessment_created_idx
  on public.human_decisions (risk_assessment_id, created_at desc);
create index human_decisions_org_created_idx
  on public.human_decisions (organization_id, created_at desc);

create table public.decision_audit_heads (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  last_sequence bigint not null default 0 check (last_sequence >= 0),
  last_hash text not null default repeat('0', 64) check (length(last_hash) = 64),
  updated_at timestamptz not null default now()
);

create table public.decision_audit_ledger (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  sequence_number bigint not null check (sequence_number > 0),
  event_type text not null check (length(btrim(event_type)) between 1 and 120),
  actor_id uuid references public.profiles (id) on delete restrict,
  entity_type text not null check (length(btrim(entity_type)) between 1 and 120),
  entity_id uuid not null,
  occurred_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  previous_hash text not null check (length(previous_hash) = 64),
  entry_hash text not null check (length(entry_hash) = 64),
  unique (organization_id, sequence_number)
);

create index decision_audit_ledger_org_sequence_idx
  on public.decision_audit_ledger (organization_id, sequence_number desc);

alter table public.risk_assessments enable row level security;
alter table public.human_decisions enable row level security;
alter table public.decision_audit_heads enable row level security;
alter table public.decision_audit_ledger enable row level security;

revoke all privileges on public.risk_assessments, public.human_decisions,
  public.decision_audit_heads, public.decision_audit_ledger from anon, authenticated;
grant select on public.risk_assessments, public.human_decisions, public.decision_audit_ledger to authenticated;
grant select on public.decision_policies to authenticated;
revoke insert, update, delete on public.decision_policies from authenticated;

grant select on public.risk_assessments, public.human_decisions, public.decision_audit_ledger to service_role;
revoke insert, update, delete on public.risk_assessments, public.human_decisions,
  public.decision_audit_heads, public.decision_audit_ledger from service_role;

create policy "Organization members may read risk assessments" on public.risk_assessments
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Organization members may read human decisions" on public.human_decisions
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Organization members may read decision audit ledger" on public.decision_audit_ledger
  for select to authenticated using (public.is_organization_member(organization_id));

create or replace function public.prevent_decision_ledger_rewrite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Decision history and audit entries are append-only.'
    using errcode = '55000';
end;
$$;

create trigger risk_assessments_prevent_rewrite
  before update or delete on public.risk_assessments
  for each row execute function public.prevent_decision_ledger_rewrite();
create trigger human_decisions_prevent_rewrite
  before update or delete on public.human_decisions
  for each row execute function public.prevent_decision_ledger_rewrite();
create trigger decision_audit_ledger_prevent_rewrite
  before update or delete on public.decision_audit_ledger
  for each row execute function public.prevent_decision_ledger_rewrite();

create or replace function public.calculate_decision_audit_hash(
  p_organization_id uuid,
  p_sequence_number bigint,
  p_event_type text,
  p_actor_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_occurred_at timestamptz,
  p_payload jsonb,
  p_previous_hash text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'organization_id', p_organization_id,
          'sequence_number', p_sequence_number,
          'event_type', p_event_type,
          'actor_id', p_actor_id,
          'entity_type', p_entity_type,
          'entity_id', p_entity_id,
          'occurred_at', pg_catalog.to_char(
            p_occurred_at at time zone 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'payload', p_payload,
          'previous_hash', p_previous_hash
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

create or replace function public.append_decision_audit_event(
  p_organization_id uuid,
  p_event_type text,
  p_actor_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_head public.decision_audit_heads%rowtype;
  v_sequence bigint;
  v_timestamp timestamptz := pg_catalog.clock_timestamp();
  v_hash text;
begin
  insert into public.decision_audit_heads (organization_id)
  values (p_organization_id)
  on conflict (organization_id) do nothing;

  select * into v_head
  from public.decision_audit_heads
  where organization_id = p_organization_id
  for update;

  v_sequence := v_head.last_sequence + 1;
  v_hash := public.calculate_decision_audit_hash(
    p_organization_id, v_sequence, p_event_type, p_actor_id,
    p_entity_type, p_entity_id, v_timestamp, p_payload, v_head.last_hash
  );

  insert into public.decision_audit_ledger (
    organization_id, sequence_number, event_type, actor_id, entity_type,
    entity_id, occurred_at, payload, previous_hash, entry_hash
  ) values (
    p_organization_id, v_sequence, p_event_type, p_actor_id, p_entity_type,
    p_entity_id, v_timestamp, p_payload, v_head.last_hash, v_hash
  );

  update public.decision_audit_heads
  set last_sequence = v_sequence,
      last_hash = v_hash,
      updated_at = v_timestamp
  where organization_id = p_organization_id;
end;
$$;

create or replace function public.create_decision_policy_version(
  p_organization_id uuid,
  p_actor_id uuid,
  p_name text,
  p_description text,
  p_category text,
  p_effective_at timestamptz,
  p_rules jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
  v_policy_id uuid;
begin
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = p_actor_id
      and role in ('owner', 'admin')
  ) then
    raise exception 'Only organization owners and admins may manage procurement policies.'
      using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 160
    or p_description is null or length(p_description) > 1000
    or p_category is null or p_category !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_effective_at is null or jsonb_typeof(p_rules) <> 'object'
    or not (p_rules ? 'mandatoryEvidence' and p_rules ? 'thresholds' and p_rules ? 'rules') then
    raise exception 'The procurement policy definition is invalid.'
      using errcode = '22023';
  end if;
  if p_effective_at > pg_catalog.statement_timestamp() then
    raise exception 'Future-effective procurement policy versions are not supported.'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || p_category, 0)
  );

  select coalesce(max(version), 0) + 1 into v_version
  from public.decision_policies
  where organization_id = p_organization_id and category = p_category;

  update public.decision_policies
  set is_active = false
  where organization_id = p_organization_id
    and category = p_category
    and is_active;

  insert into public.decision_policies (
    organization_id, name, description, category, version, effective_at, rules, is_active
  ) values (
    p_organization_id, btrim(p_name), p_description, p_category, v_version,
    p_effective_at, p_rules, true
  ) returning id into v_policy_id;

  perform public.append_decision_audit_event(
    p_organization_id,
    'policy.version_created',
    p_actor_id,
    'decision_policy',
    v_policy_id,
    jsonb_build_object('name', btrim(p_name), 'category', p_category, 'version', v_version)
  );
  return v_policy_id;
end;
$$;

create or replace function public.set_decision_policy_enabled(
  p_organization_id uuid,
  p_actor_id uuid,
  p_policy_id uuid,
  p_enabled boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text;
begin
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = p_actor_id
      and role in ('owner', 'admin')
  ) then
    raise exception 'Only organization owners and admins may manage procurement policies.'
      using errcode = '42501';
  end if;

  select category into v_category
  from public.decision_policies
  where id = p_policy_id and organization_id = p_organization_id;
  if not found then
    raise exception 'The policy is unavailable in this organization.'
      using errcode = 'P0002';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || v_category, 0)
  );

  perform 1
  from public.decision_policies
  where id = p_policy_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'The policy is unavailable in this organization.'
      using errcode = 'P0002';
  end if;

  if p_enabled then
    update public.decision_policies
    set is_active = false
    where organization_id = p_organization_id
      and category = v_category
      and is_active
      and id <> p_policy_id;
  end if;

  update public.decision_policies
  set is_active = p_enabled
  where id = p_policy_id and organization_id = p_organization_id;
  perform public.append_decision_audit_event(
    p_organization_id,
    case when p_enabled then 'policy.enabled' else 'policy.disabled' end,
    p_actor_id,
    'decision_policy',
    p_policy_id,
    jsonb_build_object('category', v_category, 'enabled', p_enabled)
  );
  return true;
end;
$$;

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
  v_case_category := pg_catalog.lower(pg_catalog.regexp_replace(
    pg_catalog.btrim(coalesce(v_case_category, '')),
    '[^a-z0-9]+', '-', 'g'
  ));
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

create or replace function public.record_human_decision(
  p_organization_id uuid,
  p_actor_id uuid,
  p_risk_assessment_id uuid,
  p_status text,
  p_notes text,
  p_override_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assessment public.risk_assessments%rowtype;
  v_expected_status text;
  v_decision_id uuid;
  v_decided_at timestamptz := pg_catalog.clock_timestamp();
begin
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = p_actor_id
      and role in ('owner', 'admin', 'analyst')
  ) then
    raise exception 'You are not authorized to review decisions in this organization.'
      using errcode = '42501';
  end if;
  if p_status not in ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ON_HOLD', 'NEEDS_MORE_EVIDENCE')
    or p_notes is null or length(btrim(p_notes)) not between 1 and 2000
    or (p_override_reason is not null and length(btrim(p_override_reason)) not between 1 and 2000) then
    raise exception 'A valid decision status and reviewer note are required.'
      using errcode = '22023';
  end if;

  select * into v_assessment
  from public.risk_assessments
  where id = p_risk_assessment_id and organization_id = p_organization_id;
  if not found then
    raise exception 'The risk assessment is unavailable in this organization.'
      using errcode = 'P0002';
  end if;

  v_expected_status := case v_assessment.recommendation
    when 'APPROVE' then 'APPROVED'
    when 'REVIEW' then 'PENDING_REVIEW'
    else 'ON_HOLD'
  end;
  if p_status <> v_expected_status
    and (p_override_reason is null or length(btrim(p_override_reason)) = 0) then
    raise exception 'A reason is required when the human decision differs from the recommendation.'
      using errcode = '22023';
  end if;

  insert into public.human_decisions (
    organization_id, risk_assessment_id, reviewer_id, status, notes,
    override_reason, decided_at
  ) values (
    p_organization_id, p_risk_assessment_id, p_actor_id, p_status, btrim(p_notes),
    nullif(btrim(p_override_reason), ''), v_decided_at
  ) returning id into v_decision_id;

  perform public.append_decision_audit_event(
    p_organization_id,
    'human_decision.recorded',
    p_actor_id,
    'risk_assessment',
    p_risk_assessment_id,
    jsonb_build_object(
      'human_decision_id', v_decision_id,
      'status', p_status,
      'override_reason', nullif(btrim(p_override_reason), '')
    )
  );
  return v_decision_id;
end;
$$;

create or replace function public.verify_decision_audit_chain(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_head public.decision_audit_heads%rowtype;
  v_entry public.decision_audit_ledger%rowtype;
  v_expected_sequence bigint := 1;
  v_previous_hash text := repeat('0', 64);
  v_expected_hash text;
  v_valid boolean := true;
  v_invalid_sequence bigint := null;
begin
  if not public.is_organization_member(p_organization_id) then
    raise exception 'Organization membership is required to verify its audit ledger.'
      using errcode = '42501';
  end if;

  select * into v_head
  from public.decision_audit_heads
  where organization_id = p_organization_id;
  if not found then
    if exists (
      select 1 from public.decision_audit_ledger
      where organization_id = p_organization_id
    ) then
      return jsonb_build_object(
        'valid', false,
        'entryCount', 0,
        'firstInvalidSequence', 1
      );
    end if;
    return jsonb_build_object('valid', true, 'entryCount', 0, 'firstInvalidSequence', null);
  end if;

  for v_entry in
    select * from public.decision_audit_ledger
    where organization_id = p_organization_id
    order by sequence_number
  loop
    v_expected_hash := public.calculate_decision_audit_hash(
      v_entry.organization_id, v_entry.sequence_number, v_entry.event_type,
      v_entry.actor_id, v_entry.entity_type, v_entry.entity_id, v_entry.occurred_at,
      v_entry.payload, v_entry.previous_hash
    );
    if v_entry.sequence_number <> v_expected_sequence
      or v_entry.previous_hash <> v_previous_hash
      or v_entry.entry_hash <> v_expected_hash then
      v_valid := false;
      v_invalid_sequence := v_entry.sequence_number;
      exit;
    end if;
    v_previous_hash := v_entry.entry_hash;
    v_expected_sequence := v_expected_sequence + 1;
  end loop;

  if v_valid and (
    v_head.last_sequence <> v_expected_sequence - 1
    or v_head.last_hash <> v_previous_hash
  ) then
    v_valid := false;
    v_invalid_sequence := v_expected_sequence;
  end if;

  return jsonb_build_object(
    'valid', v_valid,
    'entryCount', v_expected_sequence - 1,
    'firstInvalidSequence', v_invalid_sequence
  );
end;
$$;

revoke all on function public.calculate_decision_audit_hash(uuid, bigint, text, uuid, text, uuid, timestamptz, jsonb, text) from public, anon, authenticated;
revoke all on function public.append_decision_audit_event(uuid, text, uuid, text, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.create_decision_policy_version(uuid, uuid, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.set_decision_policy_enabled(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.record_risk_assessment(uuid, uuid, uuid, uuid, uuid, integer, integer, text, text, jsonb, jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.record_human_decision(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.verify_decision_audit_chain(uuid) from public, anon;

grant execute on function public.create_decision_policy_version(uuid, uuid, text, text, text, timestamptz, jsonb) to service_role;
grant execute on function public.set_decision_policy_enabled(uuid, uuid, uuid, boolean) to service_role;
grant execute on function public.record_risk_assessment(uuid, uuid, uuid, uuid, uuid, integer, integer, text, text, jsonb, jsonb, jsonb, jsonb, timestamptz) to service_role;
grant execute on function public.record_human_decision(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.verify_decision_audit_chain(uuid) to authenticated, service_role;
