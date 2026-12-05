# Database foundation

The initial migration is `supabase/migrations/202612010001_initial_schema.sql`; procurement workflow fields are added by `supabase/migrations/202612020001_procurement_evidence_workflows.sql`. Deterministic assessment, human review and the decision ledger are added by `supabase/migrations/202612040001_deterministic_decisions.sql`. Migration status is project-specific; verify the target project's migration history before applying any authored migration.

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
| `risk_assessments` | Append-only official score, recommendation, risk factors, evidence snapshot and immutable policy snapshot. |
| `human_decisions` | Append-only reviewer status, notes, identity, timestamp and any required override reason. |
| `decision_audit_ledger` | Tenant-scoped event chain with per-organization sequence, previous hash and SHA-256 entry hash. |
| `decision_audit_heads` | Private per-organization chain head used to serialize appends and detect missing tail entries. |

Tenant-bound composite foreign keys prevent records from referencing a supplier, case, document or decision in a different organization. Operational tables use UUID primary keys and timestamps; indexes cover tenant/status, relationships and chronological history.

## Tenant setup

`public.is_organization_member(uuid)` and `public.has_organization_role(uuid, text[])` are `SECURITY DEFINER` predicates with an empty `search_path`; RLS uses them to enforce membership and role checks. `public.create_organization_with_owner(text, text)` is callable only by `authenticated`, derives the creator from `auth.uid()`, and atomically creates the organization and that caller's `owner` membership. It accepts no owner/user ID. Direct browser inserts or role changes on `organizations` and `organization_members` are not granted; invitations and membership administration must use a later trusted workflow.

## Role permissions

| Role | Permissions |
| --- | --- |
| `owner`, `admin` | Read organization records; manage organization profile; create/update suppliers, cases, evidence and conflicts; delete those operational records; create policy versions and toggle policy activation; add outcome feedback; run assessments and record reviews. |
| `analyst` | Read organization records; create/update suppliers, cases, evidence and conflicts; add outcome feedback; run assessments and record reviews. No destructive deletes or policy administration. |
| `viewer` | Read-only access to organization records. |
| All members | Read decisions, decision traces, audit events and outcome feedback. |

Official risk assessments and human decisions are written only by the authenticated `decision-workflow` Edge Function through narrowly granted database functions. The function verifies the user and organization role, loads the current case/evidence/policy from Supabase, and runs deterministic TypeScript evaluation server-side; the browser cannot submit an official score. Risk inputs, factor breakdown, evidence references, full policy version and original recommendation are stored in append-only snapshots. Human outcomes and reviewer notes are separate append-only records; a differing outcome requires an override reason.

Policy definitions are validated with Zod before the server creates a new organization/category version. Database functions independently check membership and role, serialize version assignment, activate the new version and append an audit event atomically. Policy name, version and rules are immutable after insert; activation can be toggled only through the trusted function, and policy deletion is not granted.

The decision audit ledger uses a zero-filled 64-character genesis hash, organization-local sequential numbers, a transaction-locked head, and SHA-256 over deterministic JSONB (timestamps are normalized to UTC). Stored ledger entries cannot be updated or deleted by application roles. Verification checks entry hashes, previous-hash links, sequence gaps and the stored head. This makes ordinary modifications detectable; it does not prevent a privileged database administrator from rewriting the ledger and its head.

The what-if simulator reads a saved snapshot and runs the same pure deterministic engine on copied hypothetical inputs in the browser. It never writes an assessment, evidence change, human decision, or audit event.

The second migration keeps `supplier-evidence` private and restricts it to PDF MIME type and 20 MiB. Every object must be stored under `<organization-uuid>/<document-uuid>/<filename>`. All members may read within their organization; analysts/admins/owners may upload or replace; only admins/owners may delete associated documents. Analysts may delete only same-organization storage objects with no matching evidence metadata row, allowing failed uploads to clean up their orphaned object. Policies check membership and organization path. The UI uses short-lived signed URLs for viewing; no public bucket or public document URL is used.

Extracted text is stored as a JSON array of `{ page_number, text }` in `evidence_documents.extracted_content`. Claims use the existing `evidence_claims` table: `claim_key` is the claim type, `claim_value` contains `{ value, source_quote }`, `page_number` stores provenance and `confidence` stores extraction confidence. Explicitly not-found fields are persisted with null value/quote and null page/confidence. `created_at` is the extraction timestamp. AI confidence is not evidence that a claim is true.

Explicit re-extraction is restricted to organization owners/admins. It reuses the saved page text and document identity; validated claims replace existing rows through `replace_evidence_claims_after_reprocess` in one transaction. The function also completes extraction status and appends a new decision-ledger event. A failure rolls back the replacement, while saved assessment snapshots and existing audit entries are not updated. Migration `202612040003_transactional_evidence_reprocessing.sql` adds the function without adding tables or columns.

## Remaining verification and follow-up

The application includes read-only Decision Replay and simulator workspaces. Before production use, validate all migrations and effective policies in the target Supabase project, add automated integration tests for role restrictions and cross-tenant denial, and test concurrent ledger appends. Invitation and membership administration and operational retention controls remain future work.

## Supabase deployment

From the repository root, review the additive migration and deploy it using the linked Supabase project:

```powershell
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy decision-workflow
supabase functions deploy extract-evidence
```

The Edge Function requires `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in its server environment. Supabase-hosted functions provide these project variables; for another runtime, set them as server-side secrets before deployment. Never place the service-role key in `.env.local`, a `VITE_*` variable, source control, or a browser request. The function verifies the caller's access token and membership before using its server-only client. Test authorization, append-only constraints, concurrent audit appends, and chain verification against a disposable project before using the workflow with real data.
