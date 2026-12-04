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
  v_effective_at timestamptz;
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

  select effective_at into v_effective_at
  from public.decision_policies
  where id = p_policy_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'The policy is unavailable in this organization.'
      using errcode = 'P0002';
  end if;

  if p_enabled and v_effective_at > statement_timestamp() then
    raise exception 'A future-effective policy cannot be activated.'
      using errcode = '22023';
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
