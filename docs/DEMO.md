# Recording plan (3–4 minutes)

Record your face and screen, speak in English, and open the public deployed link. Use Loom, OBS, or another recorder you already have. Check microphone/camera and avoid displaying environment files, database URLs, CLI auth files or tokens.

## Evidence remaining before the assignment video

The implementation includes LOCAL before/after stress evidence. Deployed stress tests have NOT been authorized or run. Do not describe local concurrency as deployed capacity or claim client timeouts prove dropped requests. The assignment asks for deployed API calls and visible initial failures/final constraints; obtain approval and measure hosted baseline and optimized deployments before claiming those hosted limits. Both versions share the same Neon free database; test separately, keep the same data/workload, and observe quotas.

The baseline deployment is protected: https://release-check-server-5s913jimo-depressions-projects.vercel.app. The optimized public app is https://release-check-server.vercel.app. Hosted automation may need Vercel's protection-bypass mechanism; never reveal its secret in the recording.

## Suggested sequence

**0:00–0:45 — Product demo.** Open the deployed app. Create a release with date/time and notes. Check a step to show ongoing, finish the checklist to show done, uncheck to show ongoing, save notes and refresh to demonstrate persistence. Briefly show the responsive layout. Explain that status is computed and all releases share seven steps.

**0:45–1:15 — Deployed API.** Open browser DevTools Network, filter `graphql`, and show the URL, query/variables and response for a checkbox mutation. Alternatively use the browser-console example below. Show deletion if time permits.

**1:15–2:00 — Initial failure evidence.** Show a reproducible benchmark run or the raw measured results with the actual failures visible. Current LOCAL results: 150 workers produced 52.97% failed requests; PostgreSQL logged 53300 / too many connections. At 100 workers, p95 already exceeded one second. State that the initial GraphQL/PostgreSQL helper opened and closed a connection for each operation. The original repository's REST/MongoDB version is a separate earlier implementation, not this benchmark baseline.

**2:00–2:45 — Optimization and final results.** Show the database helper changing to one shared pool capped at ten connections. Explain reuse, bounded queueing, idle cleanup on Vercel and Neon pooling across instances. Current LOCAL matched result: 150 and 300 workers had zero failures; 300-worker p95 was about 630ms. Highest sampled healthy stage improved from 50 to 300 under the chosen <1% errors / successful p95 <1s criteria.

**2:45–3:30 — Remaining limits and proof.** The separate LOCAL extension misses latency at 400 and sees failures at 800; the pool does not remove CPU or queue limits. Show the README, automated tests and results JSON. If hosted tests have since been approved/completed, use their actual numbers and raw evidence, and clearly distinguish them from the local experiment. Close with the deployed link and GitHub repository.

## Safe deployed query in browser console

Open the deployed app first, then DevTools Console. This is a read-only request:

```js
await fetch('/api/graphql', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: '{ releases(limit: 20) { nodes { id name status releaseDate } pageInfo { hasNextPage } } }'
  })
}).then(response => response.json()).then(console.log)
```

## Local benchmark replay (three terminals)

Start PostgreSQL and migrate/seed using the README. Do not run browser tests or builds during a measurement.

Terminal 1 — baseline replay:

```sh
node scripts/start-baseline.cjs
```

Terminal 2 — normal pooled API:

```sh
npm start --workspace server
```

Terminal 3 — run these sequentially (the two-minute recording window is too short for the full sweep; show an already captured run or use the focused 150-worker stage):

```sh
npm run benchmark -- --url http://127.0.0.1:3002/api/graphql --label video-baseline --concurrency 150 --duration 10
npm run benchmark -- --label video-pooled --concurrency 150 --duration 10
```

These focused replays create 1,000 background rows plus 150 worker rows, whereas the matched full sweep used 300 worker rows. Results will vary; use the newly displayed numbers and do not promise the original failure percentage will repeat exactly. Saved full-sweep evidence is in `benchmarks/baseline.json` and `benchmarks/optimized.json`.

## Final submission checklist

- Public UI/API link works without your Vercel login.
- Repository accessible to the reviewer; README has setup, decisions, endpoints, schema and measured results.
- Face visible and English narration audible; duration 2–5 minutes.
- Actual initial failures, optimization explanation and final tested limits shown.
- Distinguish hosted/local results, client timeouts/server errors, virtual workers/human users.
- Submit the repo, live link and recording at https://forms.gle/ER387znmXfN4MvzdA.
