create or replace function public.replace_evidence_claims_after_reprocess(
  p_document_id uuid,
  p_claims jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_organization_id uuid;
  v_extraction_status text;
  v_claim_count integer;
  v_updated_count integer;
begin
  v_actor_id := (select auth.uid());
  if v_actor_id is null then
    raise exception 'An authenticated user is required.';
  end if;

  select organization_id, extraction_status
  into v_organization_id, v_extraction_status
  from public.evidence_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'The evidence document is unavailable.';
  end if;
  if v_extraction_status <> 'processing' then
    raise exception 'The document must be locked for re-extraction.';
  end if;
  if not public.has_organization_role(v_organization_id, array['owner', 'admin']) then
    raise exception 'Only organization owners and admins can replace evidence claims.';
  end if;
  if p_claims is null or pg_catalog.jsonb_typeof(p_claims) is distinct from 'array' then
    raise exception 'The replacement claims must be an array of at most 500 entries.';
  end if;

  v_claim_count := pg_catalog.jsonb_array_length(p_claims);
  if v_claim_count = 0 or v_claim_count > 500 then
    raise exception 'The replacement claims must contain between 1 and 500 entries.';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_claims) as item(claim)
    where pg_catalog.jsonb_typeof(item.claim) is distinct from 'object'
      or pg_catalog.jsonb_typeof(item.claim -> 'claim_key') is distinct from 'string'
      or item.claim ->> 'claim_key' not in (
        'supplier_legal_name', 'registered_address', 'registration_number',
        'tax_identification_number', 'certificate_name', 'certificate_number',
        'certificate_status', 'issue_date', 'expiry_date', 'financial_year',
        'reporting_period', 'declared_annual_revenue', 'delivery_performance',
        'insurance_coverage', 'compliance_statement', 'other'
      )
      or pg_catalog.jsonb_typeof(item.claim -> 'claim_value') is distinct from 'object'
      or (
        case
          when pg_catalog.jsonb_typeof(item.claim -> 'claim_value') = 'object'
          then (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(item.claim -> 'claim_value'))
          else 0
        end
      ) <> 2
      or not ((item.claim -> 'claim_value') ? 'value')
      or not ((item.claim -> 'claim_value') ? 'source_quote')
      or coalesce(pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'value'), 'missing') not in ('string', 'null')
      or coalesce(pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'source_quote'), 'missing') not in ('string', 'null')
      or coalesce(pg_catalog.jsonb_typeof(item.claim -> 'page_number'), 'missing') not in ('number', 'null')
      or coalesce(pg_catalog.jsonb_typeof(item.claim -> 'confidence'), 'missing') not in ('number', 'null')
      or (
        pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'value') = 'string'
        and (
          pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'source_quote') is distinct from 'string'
          or pg_catalog.btrim(item.claim -> 'claim_value' ->> 'source_quote') = ''
          or pg_catalog.char_length(item.claim -> 'claim_value' ->> 'source_quote') > 4000
          or pg_catalog.jsonb_typeof(item.claim -> 'page_number') is distinct from 'number'
          or (item.claim ->> 'page_number')::integer <= 0
          or pg_catalog.jsonb_typeof(item.claim -> 'confidence') is distinct from 'number'
          or (item.claim ->> 'confidence')::numeric not between 0 and 1
          or pg_catalog.char_length(item.claim -> 'claim_value' ->> 'value') > 4000
        )
      )
      or (
        pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'value') = 'null'
        and (
          pg_catalog.jsonb_typeof(item.claim -> 'claim_value' -> 'source_quote') is distinct from 'null'
          or pg_catalog.jsonb_typeof(item.claim -> 'page_number') is distinct from 'null'
          or pg_catalog.jsonb_typeof(item.claim -> 'confidence') is distinct from 'null'
        )
      )
  ) then
    raise exception 'One or more replacement claims are malformed or lack valid provenance.';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(array[
      'supplier_legal_name', 'registration_number', 'tax_identification_number',
      'certificate_name', 'certificate_number', 'issue_date', 'expiry_date',
      'declared_annual_revenue', 'delivery_performance', 'insurance_coverage',
      'compliance_statement'
    ]::text[]) as required(claim_key)
    where not exists (
      select 1
      from pg_catalog.jsonb_array_elements(p_claims) as item(claim)
      where item.claim ->> 'claim_key' = required.claim_key
    )
  ) then
    raise exception 'The replacement claims are missing one or more required claim types.';
  end if;

  if exists (
    select item.claim ->> 'claim_key'
    from pg_catalog.jsonb_array_elements(p_claims) as item(claim)
    where item.claim ->> 'claim_key' <> 'other'
    group by item.claim ->> 'claim_key'
    having count(*) > 1
  ) then
    raise exception 'The replacement claims contain duplicate claim types.';
  end if;

  if not exists (
    select 1
    from public.evidence_claims
    where organization_id = v_organization_id
      and evidence_document_id = p_document_id
  ) then
    raise exception 'There are no existing claims to replace.';
  end if;

  delete from public.evidence_claims
  where organization_id = v_organization_id
    and evidence_document_id = p_document_id;

  insert into public.evidence_claims (
    organization_id, evidence_document_id, claim_key, claim_value, page_number, confidence
  )
  select
    v_organization_id,
    p_document_id,
    claim.claim_key,
    claim.claim_value,
    claim.page_number,
    claim.confidence
  from pg_catalog.jsonb_to_recordset(p_claims) as claim(
    claim_key text,
    claim_value jsonb,
    page_number integer,
    confidence numeric
  );

  update public.evidence_documents
  set extraction_status = 'completed',
      extraction_error = null
  where id = p_document_id
    and organization_id = v_organization_id
    and extraction_status = 'processing';

  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 1 then
    raise exception 'The document status could not be completed.';
  end if;

  perform public.append_decision_audit_event(
    v_organization_id,
    'evidence.claims_reprocessed',
    v_actor_id,
    'evidence_document',
    p_document_id,
    pg_catalog.jsonb_build_object('claim_count', v_claim_count)
  );

  return v_claim_count;
end;
$$;

revoke all on function public.replace_evidence_claims_after_reprocess(uuid, jsonb) from public, anon;
grant execute on function public.replace_evidence_claims_after_reprocess(uuid, jsonb) to authenticated;
