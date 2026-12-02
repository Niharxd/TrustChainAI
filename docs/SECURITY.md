# Security status and assumptions

## Implemented foundation

- Supabase browser configuration accepts only the project URL and public anon key. Partial or malformed configuration fails explicitly. Do not set service-role or Gemini API credentials in any `VITE_*` variable.
- Product routes require a Supabase session. The only unauthenticated product preview is development-only, read-only, clearly labelled and uses static illustrative data.
- Every organization-owned table has RLS enabled. Access predicates check membership in the database, not a browser-supplied organization ID alone. Same-tenant composite foreign keys protect related records.
- `create_organization_with_owner` requires an authenticated caller, derives the owner from `auth.uid()`, and creates the organization and owner membership in one transaction. It accepts no caller-supplied user ID. Direct browser membership/role changes are not granted.
- RLS distinguishes `owner`/`admin`, `analyst`, and `viewer`. Viewers are read-only; analysts can create/update operational supplier, case and evidence data; destructive operations and policy administration are restricted to owners/admins.
- Decision policy definitions are immutable after creation (new versions are separate rows); only owner/admin activation changes are permitted. Policies cannot be deleted by authenticated users.
- `decisions` and `decision_traces` are read-only to authenticated clients and require a trusted server writer. Trace and audit rows have no client insert/update/delete grants or RLS policies; audit events are member-readable only.
- `supplier-evidence` remains private, is limited to 20 MiB and PDF MIME type, and retains member/role checks on organization-prefixed paths. All members may read within their organization; analyst/admin/owner may upload or update; only admin/owner may delete associated records. Analysts may delete only same-organization objects without a matching evidence metadata record to clean up failed uploads.
- The Gemini Edge Function uses the caller's authenticated anon-key client and RLS for document reads, claim writes and status updates; it does not use a service-role key. Gemini secrets are read only from Edge Function environment variables.
- Extracted claims are schema-validated and their source quotations are checked against the extracted text for the cited page before persistence. Extraction confidence is not truth verification; claims require human review.
- Browser file checks are defense-in-depth UX, never authorization. The private bucket policy is the server-side access boundary.

## Not security-verified

The migrations and Edge Function have not been deployed or exercised against a live Supabase project. No production security certification or penetration test has been performed. Member invitations/role administration, password-reset completion, trusted decision/trace/audit writers and retention controls remain future work.

Before real supplier data is used:

1. Apply both migrations to a disposable Supabase project and inspect effective RLS and Storage policies.
2. Create two organizations and test that users cannot read, write, update, delete or obtain signed URLs for another organization's records/objects.
3. Implement an audited, least-privilege invitation and membership-management path; never accept arbitrary organization IDs or roles as authorization.
4. Implement trusted server-side writers for decision outputs, traces and audit events, and test that browser clients cannot forge or mutate them.
5. Keep service-role and AI-provider credentials in trusted server-side secret storage only.
6. Add upload content scanning/validation and operational monitoring before production intake.
