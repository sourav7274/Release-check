# ReleaseCheck

A single-user release checklist built with React/Vite, Express, GraphQL and PostgreSQL. Seven fixed steps determine status: no checks = `planned`, some = `ongoing`, all = `done`.

- UI: https://release-check-server.vercel.app
- GraphQL: https://release-check-server.vercel.app/api/graphql
- GitHub: https://github.com/sourav7274/Release-check

## Plan and architecture

Plan: preserve the existing UI; replace REST/MongoDB with GraphQL/PostgreSQL; fix mobile and datetime behavior; verify real workflows; measure a functional baseline; optimize the measured bottleneck; deploy and document. Work is on `feat/graphql-postgres-release-tool`. Merging and hosted stress tests require owner approval. Original implementation: commit `7a5f712`.

React is a single-page app: one list view, with `/releases/:id` opening a slide-in detail panel beside it. Express + `graphql-http` serves typed queries/mutations; `pg` accesses PostgreSQL and Zod validates inputs. Frontend and API deploy together on the existing Vercel project. Neon hosts PostgreSQL in Singapore. Same-origin `/api` calls and one repository simplify deployment. No user management, authentication or paid AI service is needed.

## Local setup

Requires Node.js 24, npm and Docker Desktop with Linux containers.

**Entire stack, one terminal:**

```sh
docker compose up --build -d
```

UI: http://localhost:8080. API: http://localhost:3001/api/graphql. Compose starts PostgreSQL, waits for readiness, migrates and seeds, then starts the API and nginx frontend. `docker compose down` preserves the named database volume. Ports are loopback-only. Database port 5433 avoids an existing local PostgreSQL port conflict. Compose credentials are local development defaults only.

**Hot reload, one terminal:**

```sh
npm ci
docker compose up -d db
```

Copy `.env.example` to `.env.local` (PowerShell: `Copy-Item .env.example .env.local`), then:

```sh
npm run db:migrate
npm run db:init
npm run dev
```

UI: http://localhost:5173. `concurrently` runs API and Vite together. If the full Compose stack is already running, free the API port first with `docker compose stop server client`.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL URL locally; no mock fallback |
| `RELEASECHECK_DATABASE_URL` | Preferred URL on Vercel, supplied by the Neon integration |
| `PORT` | API port, default 3001 |
| `HOST` | API interface, default `0.0.0.0` |
| `CLIENT_URL` | Allowed development origin, default `http://localhost:5173` |
| `TEST_DATABASE_URL` | Explicit loopback PostgreSQL database for integration tests |

Shell variables override `.env.local`, which overrides `.env`. Never commit secrets. The Vercel integration uses the `RELEASECHECK` prefix because this project already had a MongoDB `DATABASE_URL`; that old setting remains for rollback. The owner requested fresh demo data. The original MongoDB database is untouched.

## API endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST /api/graphql` | All queries/mutations; JSON `{ "query": "...", "variables": {} }` |
| `GET /api/graphql?query=...` | Read-only GraphQL queries |
| `GET /api/health` | Real access check against the migrated releases table; 200 or 503 |

| GraphQL operation | Arguments | Result |
| --- | --- | --- |
| `releases` | `limit: Int = 20`, `offset: Int = 0`, `sort: ReleaseSort = STATUS`, `statuses: [ReleaseStatus!]` (omit = all) | `{ nodes, pageInfo: { hasNextPage, nextOffset } }` |
| `release` | `id: ID!` | Active release with steps and notes |
| `steps` | None | Fixed definitions |
| `createRelease` | `input: { name: String!, releaseDate: String!, additionalInfo: String }` | New release |
| `setReleaseStep` | `id: ID!`, `key: String!`, `completed: Boolean!` | Updated release |
| `updateReleaseInfo` | `id: ID!`, `additionalInfo: String` | Updated release; null/empty clears notes |
| `deleteRelease` | `id: ID!` | `true` after soft deletion |

```graphql
query {
  releases(limit: 20) {
    nodes { id name releaseDate status }
    pageInfo { hasNextPage nextOffset }
  }
}
```

```graphql
mutation {
  createRelease(input: {
    name: "Version 3.0"
    releaseDate: "2026-12-20T18:30:00+05:30"
    additionalInfo: "Confirm the rollback plan."
  }) { id name releaseDate status steps { key label completed } }
}
```

Executable schema: `server/src/graphql.js`. Business errors use `errors[].extensions.code`: `BAD_USER_INPUT`, `CONFLICT`, `NOT_FOUND`, `SERVICE_UNAVAILABLE`. Execution errors can have HTTP 200: clients and benchmarks inspect the body too. Transport failures use HTTP status codes.

## Database schema

One application table, `releases`. Exact DDL: `server/migrations/001_releases.sql`.

| Column | PostgreSQL type | Constraint / meaning |
| --- | --- | --- |
| `id` | UUID | Generated primary key |
| `name` | VARCHAR(120) | Required, nonblank; active names unique ignoring case/outer spaces |
| `release_date` | TIMESTAMPTZ | Required instant; API returns UTC ISO 8601 |
| `additional_info` | TEXT | Nullable, up to 10,000 characters |
| `step_state` | JSONB | Exactly seven known boolean keys; defaults false |
| `status` | TEXT GENERATED STORED | Computed from checklist; cannot be user-assigned |
| `created_at`, `updated_at` | TIMESTAMPTZ | Creation / last modification |
| `deleted_at` | TIMESTAMPTZ | Null when active, populated on soft deletion |

Indexes: UUID primary key; partial unique index on `lower(btrim(name))` for active rows; partial index matching status priority, due date and UUID ordering. `schema_migrations(name, applied_at)` is migration bookkeeping. SQL migrations run transactionally with an advisory lock. Retrying migration/seed is safe; seeding never clears existing releases. Extra demo data (14 releases across past/future dates and all three statuses) can be added through the API with `npm run seed:demo -- <graphql-url>` (defaults to http://localhost:3001/api/graphql); existing names are skipped.

## Design decisions and tradeoffs

- **Fixed steps:** one server constant and JSONB per release, no steps table. Database constraints enforce seven boolean keys. Generated status prevents stale persisted status. Changing definitions would require a deliberate schema/data migration; the brief says they never change.
- **Atomic updates:** `jsonb_set` changes one checkbox. Concurrent writes to different steps survive. Same-step competing writes and notes use last committed write; collaborative conflict resolution is outside this single-user brief.
- **Name uniqueness:** a partial unique SQL index handles simultaneous creates. Deleted names can be reused. Names are plain text, never regex queries.
- **Soft deletion:** preserves history but excludes deleted rows from every normal read/update. No restore UI or automatic retention cleanup is included.
- **Pagination and sorting:** 20 rows per UI page, API limit 1–100 and bounded offset. Fetching `limit + 1` avoids a count query. The default order is `STATUS` (ongoing, planned, done, then earliest due date). Clicking the Date column header arrow cycles `DATE_ASC` (earliest first) → `DATE_DESC` (latest first) → back to the default, with `aria-sort` on the header, like sortable tables in GitHub/Linear. Status filtering uses checkbox chips (Planned / Ongoing / Done) and is applied in SQL via `status = ANY($3)`, so pagination counts only matching rows; omitting `statuses` returns all, an empty list returns none. Sort and filter live in the URL (`?sort=DATE_ASC&status=planned,ongoing`). While re-sorting or filtering, the current rows stay visible but dimmed instead of flashing a loading message. UUID breaks ties. PostgreSQL sorts before pagination, so the order covers the entire list. Only fixed allowlisted SQL orders are used. Existing API clients default to status ordering. Changing sort or filter resets to page one; the URL preserves the choice for reloads/browser back. Stale list responses are ignored when options change quickly. Concurrent status changes can shift offset pages; cursor pagination is a future improvement at larger scale.
- **Datetime:** the form accepts local date/time, explains timezone, converts to ISO UTC, and displays date/time with timezone. PostgreSQL TIMESTAMPTZ stores an instant, avoiding date-only midnight ambiguity.
- **Usability:** preserve the existing plain-CSS identity. Linked names and a scrollable table retain mobile navigation. Release details open in a right-hand side panel instead of a new page (master–detail, like Linear/Gmail): the layout widens, the list glides left, and the panel slides in from the right. Saving notes slides the panel out and the list returns to centre with a toast. Close via ×, Escape or browser Back. The URL stays `/releases/:id` (keeping sort/filter params), so deep links and reloads reopen the panel. The list row is highlighted and its status badge updates live as steps are ticked; the list re-sorts after the panel closes. On screens ≤900px the panel is a full-height sheet sliding over the list. Creating a release keeps you on the list: the modal closes, the list refreshes, a toast confirms it and the new row briefly highlights (no panel opens). Checkbox feedback is optimistic with rollback and visible errors. Only the clicked checkbox is pending; independent steps stay enabled without flashing. Responses merge only their own step, and failures roll back only that step, preserving other changes when responses arrive out of order. Notes saves wait for pending checklist writes. Failed notes/create requests preserve input. Pending create/delete disables repeat submissions. Dialogs trap/restore focus, support Escape and lock background scroll. Dialogs/toasts are bounded to the viewport to prevent mobile tap/overflow bugs. Reduced-motion preferences are respected.
- **Security:** Zod validates names, dates, notes, UUIDs, pagination and step keys. GraphQL enforces input/boolean types and excludes editable status. SQL uses parameters; React escapes text. Body limit is 32 KiB, query depth eight, AST fields 200. Helmet adds headers; database credentials/details are hidden from clients. This is a public shared demo by assignment, not an access-controlled product. CORS is not authentication. A real public write API would need managed edge abuse/rate controls.
- **Infrastructure:** same-origin Vercel UI/API and free Neon PostgreSQL in the same region. No extra Redis, auth or step service. Migrations run explicitly, not during request handling or every cold start. Preview and production share demo data; isolated preview databases are a future improvement.
- **Rollback:** original MongoDB data/settings remain. Redeploy the previous Vercel deployment to restore the old app. PostgreSQL releases do not transfer back to MongoDB; there is no dual-write.
- **Testing:** exhaustive status unit tests, real-PostgreSQL integration tests for persistence/constraints/concurrency, and desktop/mobile browser workflows. Integration tests require an explicit local test database.
- **Dependencies:** committed lockfile; patched runtime/build packages; Express 5 and a patched `qs` override resolve audit findings. Docker uses Node 24 and a nonroot API process.
- **Performance:** measure the first functional GraphQL/PostgreSQL implementation, then optimize database connection management and repeat the same workload. No injected delays, fabricated failures, lowered PostgreSQL limits, or API/database-stack change between measurements.
- **Connection pooling:** one lazy pool per Node process, maximum ten connections, 5-second idle timeout, 2-second acquisition timeout and 3-second SQL timeout. Requests reuse connections and queue rather than opening hundreds. Vercel's `attachDatabasePool` closes idle connections before instance suspension; Neon's pooled URL adds server-side pooling across instances. Ten connections is per instance, not a global hosted limit. Pooling does not create infinite capacity: CPU, query time, queue delay and host quotas still bound throughput.

## Verification

```sh
npm test
docker compose exec -T db psql -U releasecheck -d releasecheck -c "CREATE DATABASE releasecheck_test"
```

Set `TEST_DATABASE_URL=postgresql://releasecheck:local-development-only@127.0.0.1:5433/releasecheck_test` (PowerShell: `$env:TEST_DATABASE_URL='...'`), then:

```sh
npm run test:integration
npx playwright install chromium
npm run test:e2e
npm run build
npm audit
```

Integration tests migrate the dedicated test database and remove only their rows. Browser tests start API/Vite if needed and create clearly named local E2E releases. PostgreSQL must already run. Coverage includes create, check/uncheck, status, notes, reload persistence, delete, focus and error recovery at desktop/mobile sizes.

Verified for this submission: 2 unit tests, 8 real-PostgreSQL integration tests, 10 desktop/mobile browser tests, frontend build and dependency audit (zero reported vulnerabilities). Both Docker images build and the full Compose stack passes the sequential functional smoke test. The public deployment passes the same smoke test; its evidence is [benchmarks/deployed-smoke.json](benchmarks/deployed-smoke.json). Re-run with `node scripts/smoke-deployed.mjs`; it creates and deletes one clearly named test release. GitHub Actions also runs tests/build/audit on pushes and pull requests; local verification does not imply hosted CI has completed.

Read-only browser checks also verified the public desktop/mobile list, detail navigation, refresh, seven checkboxes, no page errors and no horizontal page overflow: [benchmarks/deployed-ui.json](benchmarks/deployed-ui.json).

## Stress testing

The normal runner refuses remote API/database hosts. A separate hosted runner requires explicit execution and quota-confirmation/owner-waiver flags. Hosted tests were authorized after the owner accepted possible free-quota pauses; no paid plan was changed. Functional deployed smoke tests are separate from stress testing.

```sh
npm run benchmark -- --label baseline --concurrency 1,10,25,50,100,150,200,300 --duration 10
```

Start the local API separately. Each run creates 1,000 background releases plus one private row per maximum worker, warms up with 25 requests, then runs each concurrency stage. A worker cycles three lists, three details, two step updates, one notes update, and one create/delete pair: eleven requests per full cycle, no think time. Each has at most one request in flight. These are concurrent virtual workers, not a measured count of human users.

To replay the baseline without switching Git commits, start `node scripts/start-baseline.cjs` in a second terminal and pass `--url http://127.0.0.1:3002/api/graphql` to the benchmark. The normal API on port 3001 always uses the optimized pool. The replay helper copies the original connection lifecycle and rejects hosted databases; it cannot be toggled through the deployed API.

JSON evidence includes commit, machine/database settings, workload, durations, operation counts, response codes, throughput, all-response p50/p95, successful p95 and error rates. Healthy means <1% errors AND successful p95 <1 second. Client timeout: 2 seconds; SQL timeout: 3 seconds. Client timeouts do not prove server drops; timed-out writes may still commit. HTTP, GraphQL, network and timeout errors are separate. Cleanup removes only that run's unique prefix, including soft-deleted/late-created rows.

Measured local results: the corrected baseline's highest sampled healthy stage was **50 workers**, with latency degradation at 100 and failures at 150. Pooling remained healthy through **300 workers**: at 150 workers failures fell from **52.97% to 0%**; at 300 they fell from **98.86% to 0%**, and all-response p95 fell from **2075 ms to 630 ms**. This is a sixfold increase in the highest sampled healthy stage, not a precise capacity boundary. Peak sampled successful throughput rose from about 156 to 632 requests/second.

A separate extension found pooled p95 above one second at 400 workers, then failures at 800 (1.35%) and 1,000 (2.28%). That extension has more private worker rows and is reported separately. CPU, queueing and the colocated generator remain limits. Raw JSON, machine details, caveats, a chart and exact tables are in [benchmarks/RESULTS.md](benchmarks/RESULTS.md), [comparison.html](benchmarks/comparison.html), and [database observations](benchmarks/database-observations.txt). Regenerate tables/chart with `node scripts/report-benchmark.mjs`.

Local results cannot establish Vercel/Neon capacity: cold starts, network, quotas and multiple function instances differ. Ten-second stages are exploratory, not sustained-load guarantees. The first exploratory baseline is retained separately because it reused temporary names between stages after timed-out creates; the corrected comparison fixes that issue. No browser test or Docker build ran during the corrected comparison. A higher-level optimization opportunity is cursor pagination/projection for much larger datasets; further work should profile before adding caches or infrastructure.

### Hosted capped experiment

Both deployed versions completed the approved stages (1, 10, 25, 50, 100, 150 concurrent workers) with **zero failures**. At 150 workers, baseline p95 was **350.62 ms** and pooled p95 was **370.76 ms**. This experiment does **not** establish a hosted capacity improvement or an exact breaking point. The local connection-exhaustion result must not be presented as a hosted failure.

Requests including warm-up: **4,838 baseline + 4,848 pooled = 9,686**, below the approved 5,000/version cap. The same database had three active demo releases before each variant; each run added the same 1,000 background + 150 worker rows. All six GraphQL operations were exercised, using the same deployment-protection bypass mechanism on both immutable deployment URLs. Temporary rows were removed after allowing timed-out functions to drain; both cleanup checks found zero remaining test rows.

The hosted runner has 10-second stage ceilings and per-stage request budgets; high-concurrency stages finished in roughly 3–4 seconds when their budgets were reached. Baseline ran first, pooled second, once each. Autoscaling, caches, network and other cloud variability can affect latency. Both versions already use the Neon pooled endpoint, which differs from local direct PostgreSQL. Healthy here means <1% errors and successful p95 <1s, not a sustained-load guarantee or a human-user count.

Evidence: [hosted report](benchmarks/HOSTED-RESULTS.md), [baseline JSON](benchmarks/hosted-baseline.json), [pooled JSON](benchmarks/hosted-optimized.json), and [hosted chart](benchmarks/hosted-comparison.html). Regenerate with `node scripts/report-hosted.mjs`.

Manual replay requires private, ignored Vercel environment/project files containing the database URL and automation bypass. Never commit or display those files. The explicit command after fresh owner approval and quota verification is `node scripts/benchmark-hosted.mjs --execute --quota-confirmed`; use `--quota-waived` only when the owner explicitly accepts free-quota pause risk. The script fixes the two authorized deployment hosts, enforces 5,000 total calls/version and at most 150 workers, and stops on provider throttling/quota responses. It does not upgrade plans. No exact billed usage invoice was available; Vercel Hobby and Neon Free were confirmed.

## Deployment and submission

Vercel project `release-check-server` is linked to GitHub; production branch is `main`. Deploy this feature branch explicitly without merging. Connect free Neon under prefix `RELEASECHECK`, migrate/seed using its PostgreSQL URL securely, then deploy with `vercel --prod`. Keep TLS verification enabled.

The pre-pooling API/UI deployment is preserved at https://release-check-server-5s913jimo-depressions-projects.vercel.app (Vercel deployment protection applies). The main public URL serves the optimized version after deployment. `vercel curl /api/health --deployment <baseline-url>` can verify the protected deployment using your signed-in CLI. On Git Bash/Windows, set `MSYS_NO_PATHCONV=1` to prevent `/api/health` being rewritten to a Windows path. This preserved deployment shares the hosted demo database and was included in the capped hosted experiment.

Video still requires the owner's face and English narration for 2–5 minutes: show deployed UI/API, actual initial breaking point, optimization reasoning, and final limits. Hosted evidence is recorded, but no hosted failure point was reached within the approved cap. Local failure evidence exists separately; do not relabel it as hosted. If the evaluator requires failures specifically against deployed URLs, further authorized testing would be needed. See [docs/DEMO.md](docs/DEMO.md) for the recording plan and commands. Submission: https://forms.gle/ER387znmXfN4MvzdA.

References: [pg pooling](https://node-postgres.com/features/pooling), [Vercel pooling](https://vercel.com/kb/guide/connection-pooling-with-functions), [Neon pooling](https://neon.com/docs/connect/connection-pooling), [GraphQL HTTP](https://github.com/graphql/graphql-http), [depth limits](https://github.com/graphile/depth-limit).
