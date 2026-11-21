# Public website: Next.js 14 to 16 upgrade (Phase 11 launch blocker)

Date: 21 Nov 2026. Branch: `claude/website-nextjs16-upgrade`, cut from `claude/phase10-public-website` (PR #2) at 01101e4. **Merge PR #2 first.**
Environment: Node 24.22.3 (`/opt/node24/bin`), npm 11, Chromium from `/opt/pw-browsers`.

## Result in one paragraph

`apps/public_website` now runs on Next.js 16.4.6 and React 19.3.1, and `npm audit --omit=dev` finds **0 vulnerabilities** (it found 1 critical in next and 1 high in postcss). tsc, lint and `next build` are clean, and Vitest passes **41 of 41**. Routes, ISR revalidate values, status codes, SEO head tags, robots.txt and the sitemap match the Next 14 build exactly; both builds were run side by side to check this. **Not done: the 16 Playwright tests against a live backend.** This container has no MongoDB, and the documented way to get one (micromamba at `/opt/mm/bin/micromamba`) is not here. Fetching micromamba from conda-forge was blocked by the session's permission policy. That run is an owner action (below). Nothing was faked: the Playwright results I do report come from a run with no backend and are labelled that way.

## Versions

| Package | Before | After |
|---|---|---|
| next | 14.2.35 (`^14.2.20`) | 16.4.6 (`^16.4.6`) |
| react / react-dom | 18.3.1 | 19.3.1 |
| @types/react / @types/react-dom | 18.3.x | 19.3.0 |
| eslint | 8.57 | 9.39.5 |
| eslint-config-next | 14.2.20 | 16.4.6 |
| postcss (inside next) | 8.4.31 | 8.5.23 |

Unchanged: @playwright/test (lock already at 1.64.1, which meets next 16's peer `^1.51.1`), vitest 2.1, @testing-library/react 16.3 (supports React 19), typescript 5.x, jsdom.

## Checks (real output)

```
$ npm audit --omit=dev          # BEFORE (on 01101e4)
next  <=16.3.0-preview.10
Severity: critical
postcss  <=8.5.22
Severity: high
2 vulnerabilities (1 high, 1 critical)

$ npm audit --omit=dev          # AFTER
found 0 vulnerabilities
exit 0

$ npx tsc --noEmit
exit 0                          # (before: 10 errors, all "Cannot find name 'expect'/'describe'/'it'" in test/plain-text-body.spec.tsx; also passes with no .next folder)

$ npm run lint
> eslint .
exit 0

$ npx vitest run
 Test Files  8 passed (8)
      Tests  41 passed (41)

$ npm run build
▲ Next.js 16.4.6 (Turbopack)
✓ Compiled successfully
✓ Generating static pages using 3 workers (142/142)
exit 0
```

### Same behaviour as Next 14 (side-by-side, no backend)

I built the pre-upgrade commit (01101e4, Next 14.2.35) in a separate worktree and compared it with the upgraded build. Neither had a backend; the API base URL fell back to its default.

- `prerender-manifest.json`: 130 routes in 14, the same 130 in 16, with the **same `initialRevalidateSeconds` on every route** (0 differences). Next 16 adds only its built-in `/_global-error` and `/_not-found`.
- `next start` of both builds, 14 URLs (`/`, `/about`, `/kn/about`, `/search?from=..&to=..`, `/bus-tickets/vijayawada-to-guntur`, `/hi/bus-tickets/from-guntur`, `/operators/kaveri-express`, `/guides`, `/help`, `/track`, `/terms`, `/robots.txt`, `/sitemap.xml`, `/nope`). Every status code matched, and so did every `<title>`, `<meta>`, canonical/alternate `<link>` and JSON-LD block. robots.txt is byte-identical. sitemap.xml has the same 104 URLs; only the `<lastmod>` build timestamps differ.
- Playwright, all 16 tests, **with no backend** (`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off`): Next 14 gave 3 passed / 13 failed, and Next 16 gave **the same 3 passed / 13 failed, test by test**. The 13 failures are tests that need the backend's data (cities, routes, FAQ, terms, PNR, forms). The 3 passes are "A route with no buses is a 404", "Offers page with no live offers says so" and "Guides with none published". This shows parity only. **It is not the live-backend pass the brief asks for.**

## Every file changed and why

| File | Why |
|---|---|
| `package.json`, `package-lock.json` | Version bumps above. `lint` script changed from `next lint` (removed in Next 16) to `eslint .`. |
| `.eslintrc.json` (deleted), `eslint.config.mjs` (new) | ESLint 9 / eslint-config-next 16 need flat config. Same rule set (`eslint-config-next/core-web-vitals`). It now lints the whole app (also `views/`, `test/`, `e2e/`) instead of `next lint`'s default folders, and the result is clean. |
| 24 route files: `app/[locale]/{about,bus-tickets/[routeSlug],contact,grievance,guides,guides/[slug],help/[[...slug]],offers,operators/[operatorSlug],page,partner,privacy,refund,routes,search,terms,track}/page.tsx`, `app/{bus-tickets/[routeSlug],guides/[slug],operators/[operatorSlug],s/[token],search,track,track/share/[token]}/page.tsx` | `params` / `searchParams` are Promises from Next 15 on. Done by the official codemod (`npx @next/codemod@latest next-async-request-api .`): 24 files changed, 0 errors, no `UnsafeUnwrapped` casts left. Each page and `generateMetadata` now `await`s props. Logic, metadata text, `revalidate` and `generateStaticParams` are untouched. |
| `app/api/revalidate/route.ts` | `revalidateTag(tag)` needs a second argument in Next 16. I pass `{ expire: 0 }`, which the Next 16 docs give as the Next 14 behaviour for webhooks/route handlers (expire now, next request refetches). Secret check unchanged. |
| `components/cookie-banner.tsx`, `components/header.tsx` | eslint-plugin-react-hooks 7 (in eslint-config-next 16) adds `react-hooks/set-state-in-effect`. Both components read `localStorage` after hydration on purpose, because reading it during render would mismatch the server HTML. I kept the behaviour and added a one-line, explained `eslint-disable-next-line` on those two lines; the rule stays on everywhere else. |
| `test/plain-text-body.spec.tsx` | Added `import { describe, it, expect } from 'vitest'`. The 10 tsc errors were already on the Phase 10 branch: the file relied on globals that tsconfig doesn't type. No assertion changed. |
| `tsconfig.json` | Rewritten by `next build`: `jsx` set to `react-jsx` (mandatory in Next 16), `.next/dev/types/**/*.ts` added to `include`, arrays reformatted. |
| `next-env.d.ts` | Regenerated by Next 16 (route type imports, new docs link). |
| `next.config.mjs` | **Unchanged.** No experimental keys. `images.remotePatterns` is kept as-is; the site uses no `next/image`, `next/script`, middleware, `cookies()` or `headers()`. |
| `handoff/BOARD.md` | One line on the Phase 10 website row. |
| `handoff/website-nextjs16/REPORT.md` | This report. |

## Not done, and why

1. **Playwright against a live backend (the 16 e2e tests).** Not run, so no pass is claimed.
   - `mongod` is not installed, and `/opt/mm/bin/micromamba` does not exist in this container.
   - micro.mamba.pm and api.anaconda.org answer 403 at the proxy. conda.anaconda.org is reachable, but the session's permission policy refused the download-and-run of the micromamba binary from there.
   - `backend/node_modules` is not installed either.
2. **Dev-only audit findings** (`npm audit` including dev): 2 critical, 1 high, 3 moderate. All are in the Vitest 2 toolchain (vitest, tinypool, vite 5, vite-node, @vitest/mocker, esbuild), and the fix is vitest 5 (a major). None of them ships in the website build. This is out of this task's scope, which is production advisories.

## Owner actions

1. **Before merging, run the live Playwright suite** where MongoDB 7 is available (steps from `handoff/phase10-website/REPORT.md`, unchanged):
   1. Start a fresh mongod 7.0 replica set and Redis.
   2. Start the backend: `cd backend && npm ci && MONGODB_URI='mongodb://localhost:27017/abra_website_smoke_test?directConnection=true' TS_NODE_TRANSPILE_ONLY=1 npx ts-node -P tsconfig.json test-support/run-website-smoke.ts`
   3. Build and start the site: `cd apps/public_website && npm ci && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4610 API_BASE_URL=http://127.0.0.1:4610 npx next build && npx next start -p 3005`
   4. Run the tests: `PW_CHROMIUM_PATH=<chromium> npx playwright test --trace off`. Expect 16 passed.

   Or give a session a container with `/opt/mm/bin/micromamba` (or mongod) and let it do the run.
2. Plan a separate dev-tooling bump to vitest 5 to clear the dev-only audit findings.
3. These were already on PR #2 and are not changed here; they behave the same on 14 and 16:
   - `app/operators/[operatorSlug]/page.tsx` and its `[locale]` twin pre-render five hard-coded operator slugs (`kaveri-express`, ...). They render 404 and an e2e test checks that, but the list is invented (rule R7) and should come from the API.
   - `/nope` (any unknown single segment) answers 200 with the home page instead of 404 (it is caught by `[locale]`).
   - `images.remotePatterns` allows `https://**`, so any HTTPS host can go through `/_next/image` even though the site uses no `next/image`. Narrowing it to the real image hosts would shrink the optimizer's attack surface.

## Follow-up (21 Nov 2026): the three PR #2 findings fixed, live Playwright run done

Done in a session that has MongoDB 7.0:
- **Operator pages** are pre-built from the backend's real operators (`GET /content/operators`) instead of five invented
  slugs (rule R7); nothing is pre-built when the backend cannot be reached, and an unknown operator still answers 404.
- **Unknown addresses answer 404**: `app/[locale]/layout.tsx` calls `notFound()` when the first path part is not one of the
  7 language prefixes (`/nope` and `/xx/about` used to render the home page with status 200; `/te` still works).
- **No open image proxy**: `images.remotePatterns` (`https://**`) removed from next.config; the site uses no `next/image`.
- New Playwright test for the 404 cases.

Results on the final code: `npm audit --omit=dev` **0 vulnerabilities**; `npx tsc --noEmit` clean; `npm run lint`
clean; Vitest **41 passed**; `next build` succeeds; **Playwright 17 passed (the 16 original + the new 404 test)
against a live backend** (fresh mongod 7.0 replica set, `test-support/run-website-smoke.ts` on port 4610, the site
on `next start -p 3005`).
