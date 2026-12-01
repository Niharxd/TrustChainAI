# Development guide

## Requirements and setup

Use Node.js 20.19+ (or 22.12+) and npm. Install dependencies with `npm ci`, copy `.env.example` to `.env.local`, then run `npm run dev`. Without valid Supabase configuration, the sign-in screen explains that authentication is unavailable. Use the development-only preview to review the UI; preview data is static and never saved.

## Quality checks

- `npm run typecheck` runs the TypeScript project references.
- `npm run lint` runs Oxlint.
- `npm test` runs Vitest and Testing Library checks.
- `npm run build` type-checks and builds the production SPA.

## UI conventions

The palette, borders, typography, and surface colors are centralized in `src/App.css` and switched with `data-theme` on the document root. Theme preference is stored in local storage. Use Lucide icons, shared `.panel`/`.button` patterns and accessible labels. The Tailwind v4 and shadcn/ui component configuration is included; existing screens use small shared UI primitives with product-specific CSS tokens.

Keep sample content in the development-preview presentation layer and label it as illustrative. Do not use sample data as API success, do not claim that controls save unless they call a connected service, and do not implement risk evaluation in presentation components.

## Supabase workflow

Configure `.env.local` with project URL and anon key only. Apply migrations with the linked Supabase CLI or your reviewed migration process. Do not use service-role credentials in Vite. Test database changes with separate organizations and authenticated roles before trusting RLS behavior.

## Cloudflare Pages

Build command: `npm run build`  
Output directory: `dist`  
Required public build variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`  
SPA fallback: `public/_redirects`
