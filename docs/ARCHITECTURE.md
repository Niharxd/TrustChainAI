# Architecture

## Day 1 runtime

The browser app is a React SPA built by Vite. React Router protects all product routes behind the Supabase session. When credentials are absent, sign-in/sign-up forms stay unavailable and protected routes redirect to sign-in. A development-only `?demo=1` route allows visual review with explicitly illustrative, read-only sample content; it is gated by `import.meta.env.DEV`.

The Supabase client is created only when both public environment values are present and valid. It uses the generated-style `Database` interface in `src/types/database.ts`. Authentication is isolated in `src/app/auth.tsx`; page components do not claim to save data until data services are implemented.

## Boundaries

- **Presentation:** route layouts and reusable components in `src/App.tsx` and `src/components/ui`.
- **Authentication and session:** `src/app/auth.tsx` delegates to Supabase Auth and surfaces rejected requests.
- **Environment and client:** `src/lib/environment.ts` validates configuration; `src/lib/supabase.ts` owns client creation.
- **Tenant and persistence boundary:** Postgres RLS is authoritative. A future organization context may improve navigation but cannot replace database authorization.
- **Evidence storage:** a private bucket uses organization-prefixed object paths and membership policies. File validation in the browser is usability-only; server-side bucket limits and authorization remain the enforcement layer.
- **Decision policy:** future risk scores and recommendation rules must run deterministically in a trusted service/database boundary. AI may interpret documents or explain results, but cannot approve suppliers.

## Future decision record

The initial schema separates source documents, page-level claims, conflicts, versioned policies, immutable decision inputs, ordered traces, human feedback and audit events. This supports later evidence graph views, decision replay and what-if exploration without pretending those features are implemented today.

## Deployment

Vite emits a static SPA to `dist`. Cloudflare Pages serves the build and `public/_redirects` routes client-side paths back to the SPA entry point. Supabase hosts authentication, Postgres and private object storage. Gemini integration is intentionally deferred to secure server-side functions; no model secret belongs in the browser.
