# TrustChain AI

TrustChain AI is an AI-powered procurement decision-intelligence foundation. It is designed to evaluate suppliers using traceable evidence, deterministic policy rules and human-reviewed recommendations. AI document interpretation is a future server-side milestone; AI never autonomously approves a supplier.

## Day 1 status

**Foundation implemented; not production-connected or deployed.** The app shell, responsive design system, initial destination pages, Supabase client/auth wiring, initial tenant-scoped schema, private evidence bucket policies, and project documentation are in place. No Supabase credentials are included. Preview records are illustrative and labelled as demo data; no demo writes are simulated.

| Area | Status |
| --- | --- |
| React, TypeScript, Vite, Tailwind CSS | Implemented |
| Branded responsive shell, themes, route navigation | Implemented |
| All 13 navigation destinations | Initial layouts implemented |
| Supabase typed client and auth flows | Implemented; requires project credentials |
| PostgreSQL schema, RLS and private storage policies | Migration prepared; not applied or penetration-tested |
| Supplier/case/policy forms | UI prepared; saving is deliberately disabled |
| PDF processing, Gemini, deterministic evaluation | Not implemented |
| Cloudflare Pages deployment | Prepared; not deployed |

## Technology

- React 19, TypeScript, Vite
- Tailwind CSS v4 with centralized CSS theme tokens and shadcn/ui-compatible component configuration
- React Router, Lucide React, Recharts
- Supabase Auth, Postgres and Storage client
- Zod, React Hook Form and Vitest / Testing Library

## Structure

```text
public/
  _redirects
  branding/                 SVG wordmark and app mark
src/
  app/                      Auth provider
  components/ui/            Shared UI primitives
  lib/                      Supabase, environment and evidence-file helpers
  types/                    Database TypeScript types
  App.tsx                   Routes, application shell and initial page layouts
  App.css                   Theme tokens and responsive interface styles
supabase/
  migrations/               Initial PostgreSQL schema, RLS and storage policies
  seed.sql                  Intentionally contains no demo database records
tests/
  security/                 Storage-input / tenant-path helper checks
  unit/                     Environment validation checks
  setup.ts                  Testing Library setup
  app.test.tsx              Route, navigation and theme tests
docs/
  ARCHITECTURE.md
  DATABASE.md
  DEVELOPMENT.md
  SECURITY.md
```

## Local development

Requirements: Node.js 20.19+ (or 22.12+) and npm. The initial environment was Node.js 24.15.0 and npm 11.12.1.

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

The app starts at the Vite local URL. With no Supabase values, protected application routes send users to sign-in. In development only, use **Preview dashboard** on the sign-in screen to inspect illustrative screens. Preview access is unavailable in production builds and never simulates authentication or writes.

## Supabase setup

1. Create a Supabase project and configure its Auth email settings and allowed redirect URLs.
2. Copy the project URL and public `anon` key into `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Link the Supabase CLI to the project and apply `supabase/migrations/202612010001_initial_schema.sql` using your normal migration workflow (for example, `supabase db push`).
4. Confirm the migration, RLS policies and private `supplier-evidence` bucket in a non-production project before onboarding real data.
5. Create initial organisation and owner membership through a trusted administrative process. Browser-side organisation creation and membership grants are intentionally not permitted by this initial migration.

The app does not contain real credentials or a service-role key. Do not put service-role keys or Gemini API keys in `VITE_*` variables. See [SECURITY.md](docs/SECURITY.md) and [DATABASE.md](docs/DATABASE.md).

## Commands

```powershell
npm run dev         # local development server
npm run typecheck   # TypeScript project checks
npm run lint        # Oxlint
npm test            # focused unit and UI tests
npm run build       # typecheck and production Vite build
npm run preview     # serve the production build locally
```

## Deployment preparation

Cloudflare Pages can build this Vite application with `npm run build` and publish `dist`. Set the two Supabase public environment values in the Pages project. The `public/_redirects` file configures SPA route fallback. The app has not been deployed or verified against a Cloudflare account.

## Current limitations and next milestone

- Supabase credentials, project, migration application, email configuration and organization provisioning are external setup steps.
- UI list content exists only in the explicitly labelled development preview. Connected data queries and write workflows are not implemented.
- The password-reset request is wired; the reset-token password-update screen is not complete.
- Storage upload is disabled in the UI. The bucket restrictions, member-scoped policies, path helper and file validation foundation are prepared.
- Demo evidence and metrics are not live records or risk calculations.
- No Gemini API integration, document processing, conflict detection, deterministic risk evaluation, cryptographic audit verification or decision replay is implemented.
- Automated database/RLS tests, production security review and deployment verification remain outstanding.

**Day 2:** configure a non-production Supabase project; apply and inspect the migration; implement safe first-organization provisioning and organization context; add authenticated supplier and case reads/writes; then add storage upload/download flows and integration tests against two isolated organizations.
