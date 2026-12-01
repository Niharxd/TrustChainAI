# Database foundation

The initial migration is `supabase/migrations/202612010001_initial_schema.sql`. It has been authored but **has not been applied to a Supabase project**.

## Tables

| Table | Purpose and relationships |
| --- | --- |
| `profiles` | Auth user profile; created by an `auth.users` trigger. |
| `organizations` | Tenant/workspace boundary. |
| `organization_members` | User-to-organization membership and initial role label. |
| `suppliers` | Organization-owned supplier profile. |
| `procurement_cases` | Organization-owned case, referencing a supplier in the same organization. |
| `evidence_documents` | Private object metadata linked to a supplier, case, or both. |
| `evidence_claims` | Structured claim and optional page/confidence provenance linked to a document. |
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

The private `supplier-evidence` bucket restricts uploads to 20 MiB and PDF, DOCX, XLSX, JPEG and PNG MIME types. Every object must be stored under `<organization-uuid>/<document-uuid>/<filename>`. All members may read within their organization; analysts/admins/owners may upload or replace; only admins/owners may delete. Policies check both membership and the corresponding role against the first path segment. No public bucket or public document URL is used.

## Future work

Apply and validate this migration with Supabase/Postgres tooling. Add a trusted invitation and membership-management flow, server-generated decisions/traces/audit events, and integration tests that assert role restrictions and cross-tenant denial. Cryptographic audit linking, decision replay and business rules are schema considerations only.
