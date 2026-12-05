# Security status and assumptions

## Implemented foundation

- Supabase browser configuration accepts only the project URL and public anon key. Partial or malformed configuration fails explicitly. Do not set service-role or Gemini API credentials in any `VITE_*` variable.
- Product routes require a Supabase session. The only unauthenticated product preview is development-only, read-only, clearly labelled and uses static illustrative data.
- Every organization-owned table has RLS enabled. Access predicates check membership in the database, not a browser-supplied organization ID alone. Same-tenant composite foreign keys protect related records.
- `create_organization_with_owner` requires an authenticated caller, derives the owner from `auth.uid()`, and creates the organization and owner membership in one transaction. It accepts no caller-supplied user ID. Direct browser membership/role changes are not granted.
- RLS distinguishes `owner`/`admin`, `analyst`, and `viewer`. Viewers are read-only; analysts can create/update operational supplier, case and evidence data and may run assessments and record human reviews; destructive operations and policy administration are restricted to owners/admins.
- Decision policy definitions are immutable after creation (new versions are separate rows); policy creation and activation are routed through role-checking server/database functions. Policies cannot be inserted, updated or deleted directly by authenticated browser clients.
- `decisions` and `decision_traces` are read-only to authenticated clients and require a trusted server writer. Trace and audit rows have no client insert/update/delete grants or RLS policies; audit events are member-readable only.
- Official risk assessments and human decisions are written by the authenticated `decision-workflow` Edge Function; its service-role key stays server-side. It derives case, supplier, evidence and active policy from the database, evaluates with the deterministic engine, and records the result through transactional database functions. Authenticated browser roles have read-only access to the resulting snapshots.
- Reviewer decisions are separate immutable rows. The original recommendation, score, policy version and assessment snapshot cannot be updated; a differing reviewer decision requires a reason and is audited.
- Decision-ledger writes serialize on a private per-organization head row. Ledger entries are append-only for application roles and chain verification checks SHA-256 hashes, previous links, sequence gaps and the head. This is tamper-evident for ordinary access, not protection against a privileged administrator rewriting the complete chain and head.
- `supplier-evidence` remains private, is limited to 20 MiB and PDF MIME type, and retains member/role checks on organization-prefixed paths. All members may read within their organization; analyst/admin/owner may upload or update; only admin/owner may delete associated records. Analysts may delete only same-organization objects without a matching evidence metadata record to clean up failed uploads.
- The Gemini Edge Function uses the caller's authenticated anon-key client and RLS for document reads, claim writes and status updates; it does not use a service-role key. Gemini secrets are read only from Edge Function environment variables.
- Extracted claims are schema-validated and their source quotations are checked against the extracted text for the cited page before persistence. Extraction confidence is not truth verification; claims require human review.
- Re-extraction is an explicit owner/admin action. A security-definer database function independently checks `auth.uid()`, tenant role and the locked document state, then replaces claim rows, completes status and appends an audit event atomically; it does not update assessments or prior audit entries.
- Browser file checks are defense-in-depth UX, never authorization. The private bucket policy is the server-side access boundary.

## Not security-verified

No production security certification or penetration test has been performed. This repository review is static; deployed Supabase permissions, live tenant isolation, and external Auth/Storage behavior must be checked in the target project. Member invitations/role administration, retention controls, concurrent ledger integration tests, and live tenant/role tests remain future work.

Before real supplier data is used:

1. Apply all migrations to a disposable Supabase project and inspect effective RLS, grants, functions and Storage policies.
2. Create two organizations and test that users cannot read, write, update, delete or obtain signed URLs for another organization's records/objects.
3. Implement an audited, least-privilege invitation and membership-management path; never accept arbitrary organization IDs or roles as authorization.
4. Deploy the decision Edge Function and verify browser clients cannot forge or mutate official scores, reviews, policy history or ledger entries.
5. Keep service-role and AI-provider credentials in trusted server-side secret storage only.
6. Add upload content scanning/validation and operational monitoring before production intake.
