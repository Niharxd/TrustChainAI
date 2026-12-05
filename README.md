# TrustChain AI

TrustChain AI helps procurement teams review supplier evidence and make traceable, human-led decisions. AI extracts claims from supplier documents; deterministic, policy-configurable rules calculate risk; authorized reviewers make the final decision. Extracted claims are not verified facts, and the product does not autonomously approve suppliers.

## What it does

- Organization-scoped supplier, procurement case, private PDF evidence, and claim workflows.
- Evidence claims retain the source document, page, and quotation; missing information and cross-document contradictions are surfaced for review.
- A deterministic risk engine evaluates evidence against versioned policy rules and records the original evidence, policy, and assessment snapshots.
- A what-if simulator evaluates hypothetical changes in memory without modifying evidence, policies, assessments, decisions, or audit history.
- Human decisions are separately recorded, with notes and a reason when the reviewer outcome differs from the recommendation.
- Historical Decision Replay displays saved evidence, policy, assessment, review, and related ledger snapshots without recalculating or rewriting them.
- An organization-scoped SHA-256-linked decision ledger can be verified for gaps or changes. It is tamper-evident against ordinary application access, not an absolute guarantee against a privileged database administrator.

The risk model is deterministic and policy-configurable; it is **not an industry-certified risk standard**. Risk weights, thresholds, and recommendations are decision support, not professional supplier verification or an autonomous approval.

## Architecture

```text
Browser (React SPA)
  ├─ Supabase Auth session
  ├─ Organization-scoped data services ── Supabase Postgres + RLS
  ├─ Private PDF storage ───────────────── Supabase Storage
  └─ Authenticated Edge Function calls
       ├─ extract-evidence ─ Gemini API (server-side secret)
       └─ decision-workflow ─ deterministic assessment, review, policy and ledger RPCs
```

Postgres row-level security and tenant-bound foreign keys enforce organization boundaries; browser-supplied organization IDs are not authorization. The extraction function uses the caller's authenticated session and organization RLS. The decision function verifies the user and role before using its server-only service-role client and narrowly scoped database functions. Historical assessments retain immutable snapshots; changing current evidence or policy does not alter them.

See [Architecture](docs/ARCHITECTURE.md), [Database](docs/DATABASE.md), and [Security](docs/SECURITY.md) for implementation details and deployment cautions.

## Technology

- React 19, TypeScript, Vite 8, React Router
- Tailwind CSS v4, product CSS design tokens, Lucide React, Recharts
- Supabase Auth, Postgres, Row Level Security, Storage, and Edge Functions
- Gemini for evidence extraction; Zod for input and extracted-claim validation
- Vitest, Testing Library, and Oxlint

## Local setup

Requirements: Node.js 20.19+ (or 22.12+) and npm.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Set the public Supabase values in `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<public-anon-or-publishable-key>
```

Then run:

```powershell
npm run dev
```

Without those values, live authentication and records are unavailable. In development, the sign-in page offers a clearly labelled, read-only interface preview at `/?demo=1`. Preview values are illustrative static UI data; they are not database records and do not exercise extraction, risk assessment, audit, or replay workflows.

### Environment and secrets

| Variable | Where it belongs | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Vite build environment | Public Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Vite build environment | Public anon/publishable client key; database access remains subject to RLS |
| `GEMINI_API_KEY` | Supabase Edge Function secret only | Gemini evidence extraction |
| `GEMINI_MODEL` | Optional Edge Function secret/configuration | Model name; defaults to `gemini-2.5-flash` |

Never put a service-role key, Gemini key, or other secret in a `VITE_*` variable, source control, public files, or browser logs. Supabase-hosted Edge Functions provide their project URL, anon key, and service-role key in the server environment; the decision function requires the service-role key there. Do not copy it into the frontend environment.

## Supabase setup

Use a disposable Supabase project first. Review the migrations and verify the resulting RLS, Storage policies, grants, and functions before handling supplier information.

1. Create a Supabase project. Configure Auth email confirmation, the Site URL, and allowed redirect URLs for the exact local and production app origins.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` locally and in the Cloudflare Pages build environment.
3. Link the Supabase CLI and apply the six migrations:

   ```powershell
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

4. Deploy both authenticated Edge Functions:

   ```powershell
   supabase functions deploy extract-evidence
   supabase functions deploy decision-workflow
   ```

   JWT verification is enabled in `supabase/config.toml`; both functions also verify the caller's Supabase user. Do not disable this verification.
5. Set the Gemini key only in Supabase:

   ```powershell
   supabase secrets set GEMINI_API_KEY=YOUR_GEMINI_KEY
   ```

   Optionally configure `GEMINI_MODEL`. Never put either value in a frontend environment.
6. Confirm the `supplier-evidence` bucket is private and enforces PDF-only, 20 MiB uploads, and confirm the organization membership, role, and cross-tenant restrictions.
7. Create or use an authenticated organization. The repository's `supabase/seed.sql` intentionally creates no supplier, case, or evidence records.

Organization membership is created through the authenticated onboarding RPC. Invitation and membership administration are not implemented. See [Database](docs/DATABASE.md) for migration roles, snapshots, and policy behavior.

## Demo workflow

For a connected demo, use the already prepared synthetic organization, supplier, case, evidence, and assessment in the target Supabase project if they are present. Do not create duplicates or re-run the official assessment if preserving its existing historical snapshot is important.

1. Sign in and open the organization workspace.
2. Open the existing supplier and procurement case; inspect the private submitted PDF.
3. Review extracted claims with their page/quotation provenance, missing requirements, and contradiction findings; open the evidence graph.
4. Inspect the saved assessment, its deterministic score factors, hard stops, and the exact policy version.
5. Use the simulator to explore hypothetical evidence or threshold changes; results are not saved.
6. Record a human decision only if the demonstration requires it; a differing outcome requires an override reason.
7. Verify the decision audit ledger and open Decision Replay for the original historical snapshot.
8. Review Analytics and dashboard content, noting which values are connected data versus illustrative preview data.

Do not treat AI-extracted statements as verified facts. A registered-address contradiction changes only a **subsequent** assessment, and only if the active policy includes a rule that responds to that finding; it does not modify an existing assessment snapshot.

**Repository demo-data limitation:** the app's development preview has static sample suppliers and cases, while `supabase/seed.sql` is empty. The synthetic supplier PDF text under `tests/fixtures/` is test input, not an automatically provisioned live demo record. Therefore the live end-to-end journey above must be verified against the already configured project; this repository alone cannot prove that those live records exist.

## Deployment: Cloudflare Pages

Deployment is prepared but is not performed by this repository.

- Framework preset: Vite (or none)
- Build command: `npm run build`
- Build output directory: `dist`
- Build environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- SPA fallback: `public/_redirects` (`/* /index.html 200`)

After creating the Pages project, add its exact production origin to Supabase Auth's Site URL and redirect URL allowlist. Keep Gemini and service-role secrets in Supabase only. Set the `GEMINI_API_KEY` Supabase Edge Function secret and deploy both functions separately. Do not claim production deployment until the actual Pages URL, Auth redirects, function deployments, and live workflows have been checked.

## Quality checks

```powershell
npm test
npm run typecheck
npm run lint
npm run build
git diff --check
```

## Known limitations and release checklist

- No Cloudflare Pages URL or live deployment configuration is included in this repository.
- Live Auth, RLS, Storage access, Edge Functions, Gemini extraction, and the connected synthetic demo require external Supabase credentials and project setup; local unit tests do not verify them.
- OCR is not available for scanned/image-only PDFs. Upload limits and MIME restrictions do not replace malware scanning or operational retention controls.
- Organization invitations and member/role administration are not implemented.
- Live dashboard/analytics aggregation is not implemented: connected views show empty states, while development-preview metrics are illustrative only.
- The risk policy is configurable deterministic decision support, not an industry-certified standard. Human reviewers remain responsible for procurement outcomes.

Before presenting the release, check:

- [ ] Desktop dashboard and supplier, case, evidence, decision, simulator, replay, ledger, policy, analytics, and settings views.
- [ ] Mobile navigation, forms, tables, dialogs, loading/error/empty states, and horizontal overflow.
- [ ] Sign-in, email confirmation, password recovery, and organization onboarding against the target Auth configuration.
- [ ] Cross-organization reads/writes, role restrictions, signed document URLs, and Edge Function authorization in a disposable project.
- [ ] The actual configured Cloudflare Pages URL, SPA refresh routing, Auth redirects, and deployed Edge Functions.
- [ ] Replace this checklist with approved screenshots of the connected synthetic demo. Do not include real confidential supplier information.
