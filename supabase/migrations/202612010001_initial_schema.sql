create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'analyst', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  registration_number text,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  status text not null default 'onboarding' check (status in ('active', 'inactive', 'onboarding')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create table public.procurement_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 240),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'completed', 'on_hold')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete restrict
);

create table public.evidence_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid,
  procurement_case_id uuid,
  storage_path text not null unique,
  document_type text not null check (length(trim(document_type)) between 1 and 100),
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'processing', 'completed', 'failed')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  check (supplier_id is not null or procurement_case_id is not null),
  foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete restrict,
  foreign key (procurement_case_id, organization_id)
    references public.procurement_cases (id, organization_id) on delete restrict
);

create table public.evidence_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  evidence_document_id uuid not null,
  claim_key text not null check (length(trim(claim_key)) between 1 and 160),
  claim_value jsonb not null,
  page_number integer check (page_number is null or page_number > 0),
  confidence numeric(5, 4) check (confidence is null or confidence between 0 and 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (evidence_document_id, organization_id)
    references public.evidence_documents (id, organization_id) on delete cascade
);

create table public.evidence_conflicts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid not null,
  description text not null check (length(trim(description)) between 1 and 2000),
  severity text not null check (severity in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete restrict
);

create table public.decision_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  version integer not null check (version > 0),
  rules jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name, version),
  unique (id, organization_id)
);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid not null,
  procurement_case_id uuid,
  policy_version integer not null check (policy_version > 0),
  recommendation text not null check (recommendation in ('approve', 'review', 'hold')),
  risk_score integer not null check (risk_score between 0 and 100),
  inputs jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete restrict,
  foreign key (procurement_case_id, organization_id)
    references public.procurement_cases (id, organization_id) on delete restrict
);

create table public.decision_traces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  decision_id uuid not null,
  sequence_number integer not null check (sequence_number > 0),
  event_type text not null check (length(trim(event_type)) between 1 and 120),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (decision_id, sequence_number),
  foreign key (decision_id, organization_id)
    references public.decisions (id, organization_id) on delete cascade
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (length(trim(event_type)) between 1 and 120),
  resource_type text not null check (length(trim(resource_type)) between 1 and 120),
  resource_id uuid,
  payload jsonb not null default '{}'::jsonb,
  previous_hash text,
  event_hash text,
  created_at timestamptz not null default now()
);

create table public.outcome_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  decision_id uuid not null,
  outcome text not null check (length(trim(outcome)) between 1 and 120),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (decision_id, organization_id)
    references public.decisions (id, organization_id) on delete cascade
);

create index organization_members_user_id_idx on public.organization_members (user_id);
create index suppliers_organization_status_idx on public.suppliers (organization_id, status);
create index procurement_cases_org_status_idx on public.procurement_cases (organization_id, status);
create index procurement_cases_supplier_idx on public.procurement_cases (supplier_id, organization_id);
create index evidence_documents_org_status_idx on public.evidence_documents (organization_id, extraction_status);
create index evidence_documents_supplier_idx on public.evidence_documents (supplier_id, organization_id);
create index evidence_documents_case_idx on public.evidence_documents (procurement_case_id, organization_id);
create index evidence_claims_document_idx on public.evidence_claims (evidence_document_id, organization_id);
create index evidence_conflicts_org_status_idx on public.evidence_conflicts (organization_id, status);
create index decision_policies_active_idx on public.decision_policies (organization_id, is_active);
create index decisions_supplier_created_idx on public.decisions (supplier_id, created_at desc);
create index decisions_org_recommendation_idx on public.decisions (organization_id, recommendation);
create index decision_traces_decision_sequence_idx on public.decision_traces (decision_id, sequence_number);
create index audit_events_org_created_idx on public.audit_events (organization_id, created_at desc);
create index audit_events_resource_idx on public.audit_events (organization_id, resource_type, resource_id);
create index outcome_feedback_decision_idx on public.outcome_feedback (decision_id, organization_id);

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger organizations_set_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger suppliers_set_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();
create trigger procurement_cases_set_updated_at before update on public.procurement_cases
  for each row execute function public.set_updated_at();
create trigger evidence_documents_set_updated_at before update on public.evidence_documents
  for each row execute function public.set_updated_at();
create trigger evidence_claims_set_updated_at before update on public.evidence_claims
  for each row execute function public.set_updated_at();
create trigger evidence_conflicts_set_updated_at before update on public.evidence_conflicts
  for each row execute function public.set_updated_at();
create trigger decision_policies_set_updated_at before update on public.decision_policies
  for each row execute function public.set_updated_at();

create or replace function public.prevent_decision_policy_rewrite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.name is distinct from old.name
    or new.version is distinct from old.version
    or new.rules is distinct from old.rules
    or new.created_at is distinct from old.created_at then
    raise exception 'Decision policy definitions are immutable; create a new version.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger decision_policies_prevent_definition_rewrite before update on public.decision_policies
  for each row execute function public.prevent_decision_policy_rewrite();

create trigger decisions_set_updated_at before update on public.decisions
  for each row execute function public.set_updated_at();
create trigger outcome_feedback_set_updated_at before update on public.outcome_feedback
  for each row execute function public.set_updated_at();

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''));
  return new;
end;
$$;

create trigger auth_user_profile_created after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

create or replace function public.is_organization_member(organization_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members
    where organization_id = organization_uuid
      and user_id = (select auth.uid())
  );
$$;

create or replace function public.has_organization_role(
  organization_uuid uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members as member
    where member.organization_id = organization_uuid
      and member.user_id = (select auth.uid())
      and member.role = any (allowed_roles)
  );
$$;

create or replace function public.create_organization_with_owner(
  p_name text,
  p_slug text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text;
  v_slug text;
  v_organization_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to create an organization.'
      using errcode = '42501';
  end if;

  v_name := pg_catalog.btrim(p_name);
  if v_name is null or pg_catalog.length(v_name) not between 1 and 160 then
    raise exception 'Organization name must contain between 1 and 160 characters.'
      using errcode = '22023';
  end if;

  v_slug := pg_catalog.lower(pg_catalog.btrim(p_slug));
  if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Organization slug must contain lowercase letters, numbers, and single hyphens.'
      using errcode = '22023';
  end if;

  insert into public.organizations (name, slug)
  values (v_name, v_slug)
  returning id into v_organization_id;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_organization_id, v_user_id, 'owner');

  return v_organization_id;
end;
$$;

revoke all on function public.is_organization_member(uuid) from public, anon;
grant execute on function public.is_organization_member(uuid) to authenticated;
revoke all on function public.has_organization_role(uuid, text[]) from public, anon;
grant execute on function public.has_organization_role(uuid, text[]) to authenticated;
revoke all on function public.create_organization_with_owner(text, text) from public, anon;
grant execute on function public.create_organization_with_owner(text, text) to authenticated;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.suppliers enable row level security;
alter table public.procurement_cases enable row level security;
alter table public.evidence_documents enable row level security;
alter table public.evidence_claims enable row level security;
alter table public.evidence_conflicts enable row level security;
alter table public.decision_policies enable row level security;
alter table public.decisions enable row level security;
alter table public.decision_traces enable row level security;
alter table public.audit_events enable row level security;
alter table public.outcome_feedback enable row level security;

revoke all privileges on table
  public.profiles,
  public.organizations,
  public.organization_members,
  public.suppliers,
  public.procurement_cases,
  public.evidence_documents,
  public.evidence_claims,
  public.evidence_conflicts,
  public.decision_policies,
  public.decisions,
  public.decision_traces,
  public.audit_events,
  public.outcome_feedback
from anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, update on public.organizations to authenticated;
grant select on public.organization_members to authenticated;
grant select, insert, update, delete on
  public.suppliers,
  public.procurement_cases,
  public.evidence_documents,
  public.evidence_claims,
  public.evidence_conflicts
to authenticated;
grant select, insert, update on public.decision_policies to authenticated;
grant select on public.decisions, public.decision_traces, public.audit_events to authenticated;
grant select, insert on public.outcome_feedback to authenticated;

drop policy if exists "Profiles are visible to their owner" on public.profiles;
drop policy if exists "Users may update their own profile" on public.profiles;
drop policy if exists "Organization members may view their organizations" on public.organizations;
drop policy if exists "Members may view their own memberships" on public.organization_members;
drop policy if exists "Organization members may read suppliers" on public.suppliers;
drop policy if exists "Organization members may add suppliers" on public.suppliers;
drop policy if exists "Organization members may update suppliers" on public.suppliers;
drop policy if exists "Organization members may delete suppliers" on public.suppliers;
drop policy if exists "Organization members may read procurement cases" on public.procurement_cases;
drop policy if exists "Organization members may add procurement cases" on public.procurement_cases;
drop policy if exists "Organization members may update procurement cases" on public.procurement_cases;
drop policy if exists "Organization members may delete procurement cases" on public.procurement_cases;
drop policy if exists "Organization members may read evidence documents" on public.evidence_documents;
drop policy if exists "Organization members may add evidence documents" on public.evidence_documents;
drop policy if exists "Organization members may update evidence documents" on public.evidence_documents;
drop policy if exists "Organization members may delete evidence documents" on public.evidence_documents;
drop policy if exists "Organization members may read evidence claims" on public.evidence_claims;
drop policy if exists "Organization members may add evidence claims" on public.evidence_claims;
drop policy if exists "Organization members may update evidence claims" on public.evidence_claims;
drop policy if exists "Organization members may delete evidence claims" on public.evidence_claims;
drop policy if exists "Organization members may read evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Organization members may add evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Organization members may update evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Organization members may delete evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Organization members may read decision policies" on public.decision_policies;
drop policy if exists "Organization members may add decision policies" on public.decision_policies;
drop policy if exists "Organization members may update decision policies" on public.decision_policies;
drop policy if exists "Organization members may delete decision policies" on public.decision_policies;
drop policy if exists "Organization members may read decisions" on public.decisions;
drop policy if exists "Organization members may add decisions" on public.decisions;
drop policy if exists "Organization members may update decisions" on public.decisions;
drop policy if exists "Organization members may delete decisions" on public.decisions;
drop policy if exists "Organization members may read decision traces" on public.decision_traces;
drop policy if exists "Organization members may add decision traces" on public.decision_traces;
drop policy if exists "Organization members may update decision traces" on public.decision_traces;
drop policy if exists "Organization members may delete decision traces" on public.decision_traces;
drop policy if exists "Organization members may read audit events" on public.audit_events;
drop policy if exists "Organization members may read outcome feedback" on public.outcome_feedback;
drop policy if exists "Organization members may add outcome feedback" on public.outcome_feedback;
drop policy if exists "Organization members may update outcome feedback" on public.outcome_feedback;
drop policy if exists "Organization members may delete outcome feedback" on public.outcome_feedback;
drop policy if exists "Owners and admins may update their organizations" on public.organizations;
drop policy if exists "Analysts and admins may add suppliers" on public.suppliers;
drop policy if exists "Analysts and admins may update suppliers" on public.suppliers;
drop policy if exists "Owners and admins may delete suppliers" on public.suppliers;
drop policy if exists "Analysts and admins may add procurement cases" on public.procurement_cases;
drop policy if exists "Analysts and admins may update procurement cases" on public.procurement_cases;
drop policy if exists "Owners and admins may delete procurement cases" on public.procurement_cases;
drop policy if exists "Analysts and admins may add evidence documents" on public.evidence_documents;
drop policy if exists "Analysts and admins may update evidence documents" on public.evidence_documents;
drop policy if exists "Owners and admins may delete evidence documents" on public.evidence_documents;
drop policy if exists "Analysts and admins may add evidence claims" on public.evidence_claims;
drop policy if exists "Analysts and admins may update evidence claims" on public.evidence_claims;
drop policy if exists "Owners and admins may delete evidence claims" on public.evidence_claims;
drop policy if exists "Analysts and admins may add evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Analysts and admins may update evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Owners and admins may delete evidence conflicts" on public.evidence_conflicts;
drop policy if exists "Owners and admins may add decision policies" on public.decision_policies;
drop policy if exists "Owners and admins may update decision policy activation" on public.decision_policies;
drop policy if exists "Analysts and admins may add outcome feedback" on public.outcome_feedback;

create policy "Profiles are visible to their owner" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Users may update their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Organization members may view their organizations" on public.organizations
  for select to authenticated using (public.is_organization_member(id));
create policy "Owners and admins may update their organizations" on public.organizations
  for update to authenticated
  using (public.has_organization_role(id, array['owner', 'admin']))
  with check (public.has_organization_role(id, array['owner', 'admin']));
create policy "Members may view their own memberships" on public.organization_members
  for select to authenticated using (
    user_id = (select auth.uid()) or public.is_organization_member(organization_id)
  );

create policy "Organization members may read suppliers" on public.suppliers
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add suppliers" on public.suppliers
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Analysts and admins may update suppliers" on public.suppliers
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Owners and admins may delete suppliers" on public.suppliers
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read procurement cases" on public.procurement_cases
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add procurement cases" on public.procurement_cases
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Analysts and admins may update procurement cases" on public.procurement_cases
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Owners and admins may delete procurement cases" on public.procurement_cases
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read evidence documents" on public.evidence_documents
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add evidence documents" on public.evidence_documents
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Analysts and admins may update evidence documents" on public.evidence_documents
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Owners and admins may delete evidence documents" on public.evidence_documents
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read evidence claims" on public.evidence_claims
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add evidence claims" on public.evidence_claims
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Analysts and admins may update evidence claims" on public.evidence_claims
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Owners and admins may delete evidence claims" on public.evidence_claims
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read evidence conflicts" on public.evidence_conflicts
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add evidence conflicts" on public.evidence_conflicts
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Analysts and admins may update evidence conflicts" on public.evidence_conflicts
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));
create policy "Owners and admins may delete evidence conflicts" on public.evidence_conflicts
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read decision policies" on public.decision_policies
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Owners and admins may add decision policies" on public.decision_policies
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin']));
create policy "Owners and admins may update decision policy activation" on public.decision_policies
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner', 'admin']))
  with check (public.has_organization_role(organization_id, array['owner', 'admin']));

create policy "Organization members may read decisions" on public.decisions
  for select to authenticated using (public.is_organization_member(organization_id));

create policy "Organization members may read decision traces" on public.decision_traces
  for select to authenticated using (public.is_organization_member(organization_id));

create policy "Organization members may read audit events" on public.audit_events
  for select to authenticated using (public.is_organization_member(organization_id));

create policy "Organization members may read outcome feedback" on public.outcome_feedback
  for select to authenticated using (public.is_organization_member(organization_id));
create policy "Analysts and admins may add outcome feedback" on public.outcome_feedback
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner', 'admin', 'analyst']));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'supplier-evidence',
  'supplier-evidence',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Organization members may read private supplier evidence" on storage.objects;
drop policy if exists "Organization members may upload private supplier evidence" on storage.objects;
drop policy if exists "Organization members may update private supplier evidence" on storage.objects;
drop policy if exists "Organization members may delete private supplier evidence" on storage.objects;
drop policy if exists "Analysts and admins may upload private supplier evidence" on storage.objects;
drop policy if exists "Analysts and admins may update private supplier evidence" on storage.objects;
drop policy if exists "Owners and admins may delete private supplier evidence" on storage.objects;

create policy "Organization members may read private supplier evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
  )
);

create policy "Analysts and admins may upload private supplier evidence"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
      and member.role in ('owner', 'admin', 'analyst')
  )
);

create policy "Analysts and admins may update private supplier evidence"
on storage.objects for update to authenticated
using (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
      and member.role in ('owner', 'admin', 'analyst')
  )
)
with check (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
      and member.role in ('owner', 'admin', 'analyst')
  )
);

create policy "Owners and admins may delete private supplier evidence"
on storage.objects for delete to authenticated
using (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
      and member.role in ('owner', 'admin')
  )
);
