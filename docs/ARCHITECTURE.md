# Architecture

## Runtime

The browser application is a React SPA built by Vite. React Router protects product routes with a Supabase Auth session. Once authenticated, organization membership is loaded before organization-scoped workspaces render. A development-only `?demo=1` route presents clearly labelled, static illustrative content and performs no database writes.

The Supabase client is created only when both public environment values are present and valid. It persists and refreshes the Auth session. Password recovery redirects to `/reset-password`; a recovery session can submit a new password through Supabase Auth.

## Boundaries

- **Presentation:** route layouts and shared UI in `src/App.tsx`, `src/App.css`, and `src/components`.
- **Authentication and organization context:** `src/app` loads the caller's session and memberships; organization context is for UX, not a substitute for database authorization.
- **Data services:** `src/services` use the authenticated browser client. PostgreSQL RLS and tenant-bound foreign keys are authoritative for tenant data.
- **Evidence storage:** the `supplier-evidence` bucket is private. Organization-prefixed paths, storage policies, signed viewing URLs, and upload limits enforce access; browser checks are usability-only.
- **Evidence extraction:** the authenticated `extract-evidence` Edge Function reads saved page text, calls Gemini using a server-side secret, validates returned claims and source quotations, and writes via caller RLS or a transactional reprocessing RPC.
- **Decision workflow:** the authenticated `decision-workflow` Edge Function verifies user and organization role, calculates official assessments deterministically, and calls database functions to persist assessment, review, policy, and audit records. Its service-role key remains server-side.
- **Risk and simulation:** `src/lib/risk-engine.ts` is deterministic and policy-configurable. The simulator evaluates hypothetical inputs from a saved immutable snapshot without writes.
- **Historical replay and audit:** replay renders saved assessment, evidence, and policy snapshots without recalculating. The decision ledger verifies a SHA-256 chain; it detects ordinary record changes but cannot prevent a privileged database administrator from rewriting the ledger and head.

## Decision record

An official assessment stores its original evidence, policy, score, recommendation, risk factors, and assessment snapshots. Human outcomes are separate immutable records and do not rewrite the recommendation. Policy changes create new versions, so existing assessments retain their original policy snapshot.

AI extracts and interprets evidence; deterministic rules calculate risk; humans make final procurement decisions. Extracted claims are not verified facts. The risk model is not an industry-certified standard and is not professional supplier verification.

## Deployment

Vite emits a static SPA to `dist`. Cloudflare Pages serves the build, and `public/_redirects` supplies the SPA fallback. Supabase hosts authentication, Postgres, private storage, and the two Edge Functions. `GEMINI_API_KEY` belongs only in Supabase Edge Function secrets; no AI-provider or service-role key belongs in the browser bundle.
