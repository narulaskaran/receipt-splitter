# AGENTS.md

Receipt Splitter: a Next.js app that parses receipt photos with an LLM and splits the bill. Only things you can't easily read from the code live here.

## Commands

`npm run dev` · `npm run build` · `npm run lint` · `npm test` (Jest) · `npm run test:e2e` (Playwright)

## Rules

- **Money:** use Decimal.js for all money math. Each split has one currency. Venmo links are USD only.
- **Conformance fixtures first:** `spec/conformance/*.json` is the cross-platform contract for split math, currency and share links (see `spec/README.md`). Change the fixture, then the code.
- **Share links:** the `/split?…` query format is public; old links must keep opening. Link-preview images (`/api/og/split`) must never include `phone`.
- **TypeScript:** `tsc` is TypeScript 7, but the `typescript` package is 6 so ESLint can use its JS API. Keep `jest.config.js` as JavaScript.

## Gotchas

- `POST /api/parse-receipt` (and its native alias `/api/v1/parse-receipt`) is rate-limited by a Vercel WAF rule (10 req / 10 min / IP), not by app code.
- `RECEIPT_LLM_MODEL` isn't namespaced per provider: change it with `RECEIPT_LLM_PROVIDER` or requests fail with a 400.
- The service worker and the share target only run in production builds (`npm run build && npm start`).
- Icons come from `npm run generate-icons`, which isn't part of the build; commit its output.
- The OG image font lacks ₩, ₺ and full-width ￥; `drawable()` in `split-preview.ts` swaps them.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
