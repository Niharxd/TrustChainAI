# Database foundation

The initial migration is `supabase/migrations/202612010001_initial_schema.sql`; procurement workflow fields are added by `supabase/migrations/202612020001_procurement_evidence_workflows.sql`. The migrations have been authored but **have not been applied to a Supabase project**.

## Tables

| Table | Purpose and relationships |
| --- | --- |
| `profiles` | Auth user profile; created by an `auth.users` trigger. |
| `organizations` | Tenant/workspace boundary. |
| `organization_members` | User-to-organization membership and initial role label. |
| `suppliers` | Organization-owned supplier profile with registration/tax IDs, contact fields and active/inactive/pending-review status. |
| `procurement_cases` | Organization-owned case with description, category, value and currency, referencing a supplier in the same organization. |
| `evidence_documents` | Private PDF object metadata, page-numbered extracted text, extraction status/error, and supplier/case links. |
| `evidence_claims` | Validated structured claim, source quotation in `claim_value`, page/confidence provenance and document link. |
| `evidence_conflicts` | Supplier-level conflict investigation state. |
| `decision_policies` | Versioned JSON rule configuration scoped to an organization. |
| `decisions` | Recommendation, bounded risk score, input snapshot and policy version. |
| `decision_traces` | Ordered decision timeline events linked to a decision. |
| `audit_events` | Append-oriented event record with future hash-link fields. |
| `outcome_feedback` | Human outcome feedback linked to a decision. |

Tenant-bound composite foreign keys prevent records from referencing a supplier, case, document or decision in a different organization. Operational tables use UUID primary keys and timestamps; indexes cover tenant/status, relationships and chronological history.

## Tenant setup

`public.is_organization_member(uuid)` and `public.has_organization_role(uuid, text[])` are `SECURITY DEFINER` predicates with an empty `search_path`; RLS uses them to enforce membership and role checks. `public.create_organization_with_owner(text, text)` is callable only by `authenticated`, derives the creator from `auth.uid()`, and atomically creates the organization and that caller's `owner` membership. It accepts no owner/user ID. Direct browser inserts or role changes on `organizations` and `organization_members` are not granted; invitations and membership administration must use a later trusted workflow.

## Role permissions

| Role | Permissions |
| --- | --- |
| `owner`, `admin` | Read organization records; manage organization profile; create/update suppliers, cases, evidence and conflicts; delete those operational records; create policy versions and toggle policy activation; add outcome feedback. |
| `analyst` | Read organization records; create/update suppliers, cases, evidence and conflicts; add outcome feedback. No destructive deletes or policy administration. |
| `viewer` | Read-only access to organization records. |
| All members | Read decisions, decision traces, audit events and outcome feedback. |

Decision rows and traces are system-generated and have no authenticated write grant or insert policy. Audit events are read-only to browser users. A trusted server-side writer is required for these records. Feedback is insert-only. Policy name, version and rules are immutable after insert; only owners/admins may change activation state, and policy deletion is not granted.

The second migration keeps `supplier-evidence` private and restricts it to PDF MIME type and 20 MiB. Every object must be stored under `<organization-uuid>/<document-uuid>/<filename>`. All members may read within their organization; analysts/admins/owners may upload or replace; only admins/owners may delete associated documents. Analysts may delete only same-organization storage objects with no matching evidence metadata row, allowing failed uploads to clean up their orphaned object. Policies check membership and organization path. The UI uses short-lived signed URLs for viewing; no public bucket or public document URL is used.

Extracted text is stored as a JSON array of `{ page_number, text }` in `evidence_documents.extracted_content`. Claims use the existing `evidence_claims` table: `claim_key` is the claim type, `claim_value` contains `{ value, source_quote }`, `page_number` stores provenance and `confidence` stores extraction confidence. Explicitly not-found fields are persisted with null value/quote and null page/confidence. `created_at` is the extraction timestamp. AI confidence is not evidence that a claim is true.

## Future work

Apply and validate both migrations with Supabase/Postgres tooling. Add a trusted invitation and membership-management flow, server-generated decisions/traces/audit events, and integration tests that assert role restrictions and cross-tenant denial. Cryptographic audit linking, decision replay and business rules are schema considerations only.
