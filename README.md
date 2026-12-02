# TrustChain AI

TrustChain AI is a procurement decision-intelligence platform for organization-scoped supplier records, procurement cases, private evidence and human-reviewed extraction. AI-generated claims retain page and quotation provenance; they are not verified facts and never autonomously approve suppliers.

## Day 2 status

**Workflow implementation prepared; external services are not configured or deployed from this repository.** Supplier and case CRUD, private PDF upload, PDF.js page-text extraction, an authenticated Gemini Edge Function, strict claim validation and evidence review are implemented. The Supabase migrations and Edge Function must be applied/deployed to use live records. The labelled development preview remains static, illustrative and read-only.

| Area | Status |
| --- | --- |
| React, TypeScript, Vite, Tailwind CSS | Implemented |
| Branded responsive shell, themes, route navigation | Implemented |
| All 13 navigation destinations | Initial layouts implemented |
| Supabase typed client and auth flows | Implemented; requires project credentials |
| PostgreSQL schema, RLS and private storage policies | Migrations prepared; not applied or penetration-tested |
| Supplier management | Organization-scoped create, list, search, filter, sort, detail and edit |
| Procurement cases | Organization-scoped create, list, filter, detail and edit; supplier ownership constrained by database |
| PDF evidence | Private organization-scoped upload, 20 MiB limit, progress, metadata and signed viewing |
| PDF text extraction | PDF.js extracts page-numbered text; scanned PDFs fail visibly because OCR is not available |
| Gemini evidence extraction | Server-side Edge Function implemented; deploy and configure `GEMINI_API_KEY` before use |
| Evidence claims | Strict Zod validation, source-quote/page checks, organization-scoped persistence and human review |
| Deterministic evaluation | Not implemented; no automatic approval or risk decisions |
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
  lib/                      Supabase, validation, PDF extraction and evidence contracts
  pages/                    Authenticated supplier, case and evidence workflows
  services/                 Tenant-scoped Supabase data operations
  types/                    Database TypeScript types
  App.tsx                   Routes, application shell and initial page layouts
  App.css                   Theme tokens and responsive interface styles
supabase/
  migrations/               Initial and additive workflow schema migrations
  functions/                Authenticated Gemini evidence extraction Edge Function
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
3. Link the Supabase CLI to the project and apply both migrations using `supabase db push`. The second migration adds supplier contact/tax fields, case details and evidence metadata/text fields, maps legacy `onboarding` suppliers to `pending_review`, and restricts the existing bucket to private PDF-only uploads.
4. Deploy the Edge Function with `supabase functions deploy extract-evidence`. Its JWT verification remains enabled.
5. Configure the Gemini key only as a server-side Edge Function secret: `supabase secrets set GEMINI_API_KEY=<your-key>`. Optionally set `GEMINI_MODEL` (defaults to `gemini-2.5-flash`). Never use a `VITE_GEMINI_API_KEY` variable.
6. Confirm the migrations, function deployment, RLS policies and private `supplier-evidence` bucket in a non-production project before onboarding real data.
7. Create an organization through the existing authenticated onboarding RPC. The app does not directly create membership rows or accept a browser-supplied user/role.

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

## Current limitations

- Supabase credentials, project, migration application, email configuration and organization provisioning are external setup steps.
- Connected supplier/case/evidence workflows require the migrations and Supabase project configuration above.
- The password-reset request is wired; the reset-token password-update screen is not complete.
- Demo evidence and metrics are not live records or risk calculations.
- Gemini extraction requires deployment and a valid server-side API key. Real extraction has not been run against a configured provider in this repository session.
- OCR for scanned/image-only PDFs, conflict detection, deterministic risk evaluation, cryptographic audit verification and decision replay are not implemented.
- Automated database/RLS integration tests, production security review and deployment verification remain outstanding.
