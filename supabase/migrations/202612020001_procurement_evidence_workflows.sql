alter table public.suppliers
  add column tax_identification_number text,
  add column contact_name text,
  add column contact_email text,
  add column contact_phone text;

alter table public.suppliers drop constraint suppliers_status_check;
update public.suppliers set status = 'pending_review' where status = 'onboarding';
alter table public.suppliers
  add constraint suppliers_status_check check (status in ('active', 'inactive', 'pending_review'));

alter table public.procurement_cases
  add column description text,
  add column category text,
  add column estimated_contract_value numeric(18, 2)
    check (estimated_contract_value is null or estimated_contract_value >= 0),
  add column currency text not null default 'USD'
    check (currency ~ '^[A-Z]{3}$');

alter table public.evidence_documents
  add column file_name text,
  add column mime_type text not null default 'application/octet-stream',
  add column file_size_bytes integer not null default 0
    check (file_size_bytes between 0 and 20971520),
  add column extracted_content jsonb,
  add column extraction_error text;

update public.evidence_documents
set file_name = 'Document (legacy)'
where file_name is null;

alter table public.evidence_documents
  alter column file_name set not null,
  alter column mime_type drop default,
  alter column file_size_bytes drop default;

comment on column public.evidence_documents.extracted_content is
  'Selectable PDF text organized as page-numbered JSON; never treated as verified evidence.';
comment on column public.evidence_documents.extraction_error is
  'Safe user-facing extraction error; do not store document text or credentials here.';

update storage.buckets
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array['application/pdf']
where id = 'supplier-evidence';

create policy "Analysts may remove orphaned supplier evidence"
on storage.objects for delete to authenticated
using (
  bucket_id = 'supplier-evidence'
  and exists (
    select 1 from public.organization_members member
    where member.organization_id::text = (storage.foldername(name))[1]
      and member.user_id = (select auth.uid())
      and member.role in ('owner', 'admin', 'analyst')
  )
  and not exists (
    select 1 from public.evidence_documents document
    where document.organization_id::text = (storage.foldername(name))[1]
      and document.id::text = (storage.foldername(name))[2]
      and document.storage_path = name
  )
);
