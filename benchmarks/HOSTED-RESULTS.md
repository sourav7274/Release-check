# Hosted stress-test results

| Workers | Baseline failures | Pooled failures | Baseline p95 | Pooled p95 |
| --- | --- | --- | --- | --- |
| 1 | 0/63 (0%) | 0/73 (0%) | 176.42 ms | 156.86 ms |
| 10 | 0/350 (0%) | 0/350 (0%) | 235.08 ms | 157.07 ms |
| 25 | 0/600 (0%) | 0/600 (0%) | 208.4 ms | 163.57 ms |
| 50 | 0/900 (0%) | 0/900 (0%) | 414.87 ms | 922.49 ms |
| 100 | 0/1300 (0%) | 0/1300 (0%) | 761.9 ms | 582.45 ms |
| 150 | 0/1600 (0%) | 0/1600 (0%) | 350.62 ms | 370.76 ms |

Highest sampled healthy stage: baseline 150; pooled 150. Healthy means <1% errors and successful-response p95 <1s. First sampled failures: baseline none observed; pooled none observed. No observed failure means the breaking point was not reached within the approved cap; it does not prove unlimited capacity.

## Scope and reproducibility

- Baseline: https://release-check-server-5s913jimo-depressions-projects.vercel.app/api/graphql
- Pooled: https://release-check-server-df1xi62r5-depressions-projects.vercel.app/api/graphql
- Requests, including warm-up: baseline 4838/5000; pooled 4848/5000. No paid plan changes.
- Both Vercel deployments use Singapore functions, the same Neon PostgreSQL database, the same automation-bypass mechanism, and identical 1,000 background + 150 private worker rows. Runs are sequential with cleanup between versions.
- Six stages (1, 10, 25, 50, 100, 150 workers), at most ten seconds per stage, per-stage request budgets and a 5-second client timeout. A worker has one request in flight and no think time. A stage can end at its request budget before ten seconds; exact durations and operation counts are in the raw JSON.
- All six GraphQL operations are exercised. HTTP status errors, GraphQL errors, network failures and client timeouts are distinct. Timeouts do not prove dropped requests; a write may still commit.
- Cleanup waits sixteen seconds beyond the last measured request, then removes only each run's unique prefix directly in SQL. Verified cleanup: baseline true (0 remaining); pooled true (0 remaining).
- Quota condition: Owner waived remaining-quota verification; free plans confirmed, no paid upgrades.
- Raw evidence: [baseline](hosted-baseline.json), [pooled](hosted-optimized.json). Data represents short closed-loop virtual-worker experiments from one Windows client, not exact human-user capacity, sustained-load guarantees or an exhaustive ceiling.
- The immutable baseline was captured before pooling. The current public app uses the pooled version. No PR merge is needed to reproduce these deployed versions.

## Interpretation

The baseline ran first and the pooled version second, once each. Warm cache, autoscaling, instance placement and other cloud variability can affect the observed latency difference. This is an observed comparison, not proof that pooling alone caused the entire delta. The baseline also uses the Neon pooled URL, so it already benefits from provider-side pooling; local PostgreSQL connection-exhaustion results need not reproduce in this hosted setup. Each capped high-concurrency stage can be only a few seconds long. Neither an exact breaking point nor sustained capacity was established if all stages succeeded.
