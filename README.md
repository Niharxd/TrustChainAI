<p align="center">
  <img src="public/branding/trustchain-wordmark-light.png" alt="TrustChain AI" width="360">
</p>

# TrustChain AI

**AI-powered procurement decision intelligence that turns supplier evidence into explainable, risk-aware and auditable recommendations.**

[Open the live application](https://trustchainai.pages.dev/) · [GitHub repository](https://github.com/Niharxd/TrustChainAI)

TrustChain AI helps procurement teams assess supplier evidence without treating an AI-generated claim as a verified fact or allowing software to make the final decision. Evidence is extracted with source provenance, assessed against deterministic policy rules, and presented to a human reviewer. Preserving the evidence, policy version and review history makes a decision easier to inspect and revisit.

## Product screenshots

The public landing page and product diagrams below are captured from the running application. Workspace screenshots use the explicitly labelled development preview: its values are static illustrations, not Supabase records.

![TrustChain AI landing page](docs/screenshots/landing-page.png)

*Landing page hero. The separately captured graph below is a product illustration, not a live supplier relationship graph.*

![Landing page evidence relationship graphic](docs/screenshots/landing-graph.png)

![Four-step supplier evidence workflow](docs/screenshots/landing-workflow.png)

![Landing page feature cards](docs/screenshots/landing-features.png)

### Development preview

![Dashboard development preview](docs/screenshots/dashboard.png)

*The dashboard displays illustrative values and the visible preview banner; it is not connected to a database.*

![Evidence centre development preview](docs/screenshots/evidence-intelligence.png)

*The evidence-centre preview shows the intake interface and illustrative labels. Upload and extraction are not connected in preview mode.*

No risk-assessment or Decision Replay screenshot is included: the static preview does not run the official risk engine, and replay requires an authenticated organization with a saved assessment. A dedicated workspace light-mode screenshot could not be captured reliably with the available browser viewport; the landing-page capture above is in light theme. Screenshot dimensions vary with the local browser capture environment and are not represented as a consistent 1440 × 900 set.

## Core capabilities

Implemented workflows, when connected to a configured Supabase project:

- Organization-scoped supplier and procurement-case management.
- Private PDF evidence storage and Gemini-powered evidence extraction through an authenticated Edge Function.
- Structured claims with source-document, page and quotation provenance; validated claims are not independently verified facts.
- Missing-evidence and contradiction findings for reviewer inspection.
- Deterministic, policy-configurable risk assessments with explanations and saved evidence and policy snapshots.
- Human review and separately recorded decisions; an outcome that differs from a recommendation requires a reason.
- What-If Decision Simulator for hypothetical inputs without changing the saved assessment or audit history.
- Historical Decision Replay from saved assessment, evidence and policy snapshots.
- Organization-scoped, SHA-256-linked audit ledger with verification for changed or missing records.
- Versioned decision policies; changes create new versions rather than rewriting the policy snapshot used by an earlier assessment.

The risk model is **not an industry-certified risk standard** and is not professional supplier verification. AI extracts and interprets evidence; deterministic rules calculate risk; humans make final procurement decisions.

## How it works

```mermaid
flowchart LR
    PDF[Supplier PDF] --> Storage[Private Supabase Storage]
    PDF --> Text[Page text extraction]
    Text --> Extract[Authenticated extract-evidence function]
    Extract --> Gemini[Gemini extraction]
    Gemini --> Validate[Schema and source-quote validation]
    Validate --> Claims[Claims with provenance]
    Claims --> Findings[Missing evidence and contradictions]
    Claims --> Assess[Authenticated decision-workflow function]
    Findings --> Assess
    Policy[Active policy version] --> Assess
    Assess --> Snapshot[Saved deterministic assessment snapshot]
    Snapshot --> Reviewer[Human reviewer]
    Reviewer --> Decision[Separate human decision]
    Snapshot --> Ledger[Append-only audit ledger]
    Decision --> Ledger
    Snapshot --> Simulator[What-if simulation: no writes]
    Snapshot --> Replay[Decision Replay: reads saved snapshots]
```

The browser is a React single-page application. Supabase Auth provides sessions; organization-scoped services work with Postgres Row Level Security (RLS), tenant-bound relationships and a private evidence bucket. The authenticated extraction function uses Gemini with a server-side secret. The decision function checks the caller and role, evaluates risk deterministically, and records official assessments and human decisions through trusted database functions.

## Technology

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, React Router, Tailwind CSS v4, Lucide React, Recharts |
| Backend and processing | Supabase Edge Functions; Gemini for evidence extraction; PDF.js and Zod validation |
| Data and authentication | Supabase Auth, PostgreSQL, Row Level Security, Storage |
| Testing and quality | Vitest, Testing Library, TypeScript, Oxlint |
| Deployment | Cloudflare Pages for the Vite static build; Supabase hosts data, storage and Edge Functions |

## Architecture and data model

- [Architecture](docs/ARCHITECTURE.md) — runtime boundaries, evidence processing, decisions and deployment.
- [Database](docs/DATABASE.md) — schema, RLS, roles, storage and snapshot behavior.
- [Security](docs/SECURITY.md) — implemented controls and items that still require live verification.

The Vite build is served as a single-page application. `public/_redirects` provides the Cloudflare Pages SPA fallback. Authentication, database access, document storage and Edge Functions are configured separately in Supabase.

## Getting started

Requirements: Node.js 20.19+ (or 22.12+) and npm.

In Windows PowerShell:

```powershell
git clone https://github.com/Niharxd/TrustChainAI.git
Set-Location TrustChainAI
npm ci
Copy-Item .env.example .env.local
```

Set the public frontend values in `.env.local` using the exact names from `.env.example`:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<public-anon-or-publishable-key>
```

Start the development server:

```powershell
npm run dev
```

Without valid Supabase configuration, live authentication and organization data are unavailable. The development-only `/dashboard?demo=1` preview is read-only and uses static illustrative values.

Run the project checks:

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

## Supabase and deployment setup

Use a disposable Supabase project while reviewing migrations, RLS policies, grants, Storage rules and Edge Functions. Check the target project's migration history before applying migrations.

```powershell
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy extract-evidence
supabase functions deploy decision-workflow
supabase secrets set GEMINI_API_KEY=YOUR_GEMINI_KEY
```

Both functions require JWT verification. Supabase-hosted functions provide their server-side project credentials; keep `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` out of `.env.local`, `VITE_*` variables, source control and browser code. `GEMINI_MODEL` may be configured as an Edge Function setting; it is not a frontend variable.

For Cloudflare Pages, use `npm run build` with `dist` as the output directory and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build variables. Configure the production origin and redirect URLs in Supabase Auth. The repository includes an SPA fallback, but the Cloudflare Pages project, environment values, Auth redirects and function deployment must be configured and verified in their respective services; this README does not claim a new deployment.

The repository's `supabase/seed.sql` does not provision demo suppliers, cases or evidence. Use an already configured synthetic demo organization if one exists; do not assume live records are present or create duplicates.

## Security, limitations and roadmap

### Implemented safeguards

- Organization-level RLS and tenant-bound foreign keys protect organization-owned records.
- Supplier evidence is stored in a private bucket with organization-prefixed paths, PDF MIME restrictions and a 20 MiB limit.
- Gemini and service-role credentials are server-side only; the browser uses the public Supabase key subject to RLS.
- Official assessments and human decisions are written through authenticated, role-checked server/database workflows.
- Assessment, policy and reviewer snapshots preserve historical context; the audit ledger is tamper-evident for ordinary application access.

These controls are not a security certification. Live tenant isolation, effective deployed policies, Auth redirects, Storage behavior and Edge Function authorization have not been independently verified by this README. The ledger cannot prevent a privileged database administrator from rewriting the full chain and its head. Upload limits do not provide malware scanning.

### Limitations and future work

- The demo preview is static and read-only; its metrics and sample supplier names are not live data.
- Live dashboard and analytics aggregation is not implemented.
- Scanned/image-only PDF OCR is not available.
- Invitations and organization member/role administration are not implemented.
- Operational retention controls, upload content scanning and live cross-tenant/role integration tests remain follow-up work.
- Local automated tests do not verify deployed Supabase permissions, external Auth configuration, Gemini requests or Cloudflare behavior.

## License and contributions

There is currently no `LICENSE` file in the repository, so no open-source license is stated. Before reusing or distributing this project, confirm the applicable rights with the maintainers.

Bug reports and focused pull requests are welcome. Include reproduction steps and relevant tests, avoid unrelated refactors, and never attach real confidential supplier documents or credentials.
